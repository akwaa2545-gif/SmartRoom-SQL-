const { verifySession } = require("./admin-auth");
const { ApiError } = require("./core");

const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const signInRequired = () => new ApiError(401, "admin-session-required", "Please sign in to Admin again.");

function createSqlAdminSessionService({ sql, pool, secret }) {
  function withActivity(request, { ipAddress, userAgent, deviceLabel }) {
    return request.input("ipAddress", sql.NVarChar(64), ipAddress)
      .input("userAgent", sql.NVarChar(512), userAgent)
      .input("deviceLabel", sql.NVarChar(120), deviceLabel);
  }

  async function requireSqlRow(work) {
    let result;
    try {
      const connection = await pool.connect();
      result = await work(connection.request());
    } catch {
      throw new ApiError(503, "admin-session-unavailable", "Admin session validation is temporarily unavailable.");
    }
    if (!result.recordset?.[0]) throw signInRequired();
  }

  async function update(token, { metadata, revoke = false }) {
    if (!secret)
      throw new ApiError(503, "admin-auth-not-configured", "Admin tools have not been configured on this PC.");
    const session = verifySession(token, secret);
    if (!session || !guid.test(session.sid) || !guid.test(session.sessionVersion)) throw signInRequired();

    await requireSqlRow(request => {
      request.input("sessionId", sql.UniqueIdentifier, session.sid)
        .input("username", sql.NVarChar(128), session.username)
        .input("role", sql.NVarChar(20), session.role)
        .input("sessionVersion", sql.UniqueIdentifier, session.sessionVersion);
      if (metadata) withActivity(request, metadata);
      const change = revoke
        ? "RevokedAt = SYSUTCDATETIME()"
        : "LastSeenAt = SYSUTCDATETIME(), IpAddress = @ipAddress, UserAgent = @userAgent, DeviceLabel = @deviceLabel";
      return request.query(`UPDATE s SET ${change}
        OUTPUT inserted.SessionId
        FROM dbo.SmartRoomAdminSessions AS s
        JOIN dbo.SmartRoomAdmins AS a ON a.Id = s.AdminId AND a.Username = s.Username
        WHERE s.SessionId = @sessionId AND s.Username = @username AND s.Role = @role
          AND s.RevokedAt IS NULL AND s.ExpiresAt > SYSUTCDATETIME()
          AND a.IsActive = 1 AND a.Role = @role AND a.SessionVersion = @sessionVersion;`);
    });
    return session;
  }

  return {
    async persist(sessionId, account, metadata, expiresAt) {
      await requireSqlRow(request => withActivity(request, metadata)
        .input("sessionId", sql.UniqueIdentifier, sessionId)
        .input("adminId", sql.UniqueIdentifier, account.Id)
        .input("username", sql.NVarChar(128), account.Username)
        .input("role", sql.NVarChar(20), account.Role)
        .input("sessionVersion", sql.UniqueIdentifier, account.SessionVersion)
        .input("expiresAt", sql.DateTime2, expiresAt)
        .query(`INSERT INTO dbo.SmartRoomAdminSessions
            (SessionId, AdminId, Username, Role, IpAddress, UserAgent, DeviceLabel, ExpiresAt)
          OUTPUT inserted.SessionId
          SELECT @sessionId, a.Id, a.Username, a.Role, @ipAddress, @userAgent, @deviceLabel, @expiresAt
          FROM dbo.SmartRoomAdmins AS a
          WHERE a.Id = @adminId AND a.Username = @username AND a.IsActive = 1
            AND a.Role = @role AND a.SessionVersion = @sessionVersion;`));
    },
    validate(token, metadata) {
      return update(token, { metadata });
    },
    revoke(token) {
      return update(token, { revoke: true });
    },
  };
}

module.exports = { createSqlAdminSessionService };
