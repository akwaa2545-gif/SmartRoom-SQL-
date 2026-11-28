const { createPasswordRecord } = require("./admin-auth");
const { ApiError } = require("./core");

const profile = ({ Id, Username, Role }) => ({ id: Id, username: Username, role: Role });

function requireSuperAdmin(session) {
  if (session?.role !== "SUPER_ADMIN")
    throw new ApiError(403, "admin-role-required", "Only Super Admins can manage admin accounts.");
}

function createSqlAdminUserService({ sql, pool }) {
  async function changeDirectory(session, change) {
    const connection = await pool.connect();
    const transaction = new sql.Transaction(connection);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const lock = await transaction.request().query(`
        DECLARE @result int;
        EXEC @result = sp_getapplock @Resource = N'SmartRoom.Admin.Directory',
          @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 10000;
        SELECT @result AS Result;`);
      if ((lock.recordset[0]?.Result ?? -999) < 0)
        throw new ApiError(503, "admin-directory-busy", "Admin accounts are being updated. Try again.");

      const { recordset: accounts } = await transaction.request().query(`
        SELECT Id, Username, Role, CONVERT(nvarchar(36), SessionVersion) AS SessionVersion
        FROM dbo.SmartRoomAdmins WITH (UPDLOCK, HOLDLOCK) WHERE IsActive = 1;`);
      const actor = accounts.find(account => account.Username === session.username &&
        account.Role === "SUPER_ADMIN" && account.SessionVersion === session.sessionVersion);
      if (!actor)
        throw new ApiError(401, "admin-session-required", "Please sign in to Admin again.");

      const result = await change(transaction, accounts, actor);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback().catch(() => undefined);
      throw error;
    }
  }

  return {
    async list(session) {
      requireSuperAdmin(session);
      const connection = await pool.connect();
      const { recordset } = await connection.request().query(`
        SELECT Id, Username, Role FROM dbo.SmartRoomAdmins
        WHERE IsActive = 1 ORDER BY Username;`);
      return recordset.map(profile);
    },

    async create(session, input) {
      requireSuperAdmin(session);
      const username = typeof input.username === "string" ? input.username.trim() : "";
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(username))
        throw new ApiError(400, "invalid-admin-username", "Use 1–128 letters, numbers, periods, underscores, or hyphens.");
      const { password, role } = input;
      if (!["SUPER_ADMIN", "APPROVER"].includes(role))
        throw new ApiError(400, "invalid-admin-role", "Select a valid admin role.");
      if (typeof password !== "string" || password.length < 12 || password.length > 256 ||
          !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
        throw new ApiError(400, "invalid-admin-password",
          "Use 12–256 characters with a lowercase letter, an uppercase letter, and a number.");
      }
      const passwordHash = createPasswordRecord(password);
      return changeDirectory(session, async transaction => {
        try {
          const { recordset } = await transaction.request()
            .input("username", sql.NVarChar(128), username)
            .input("role", sql.NVarChar(20), role)
            .input("passwordHash", sql.NVarChar(512), passwordHash)
            .query(`INSERT INTO dbo.SmartRoomAdmins
              (Id, Username, DisplayName, Role, PasswordHash, SessionVersion, IsActive)
              OUTPUT inserted.Id, inserted.Username, inserted.Role
              VALUES (NEWID(), @username, @username, @role, @passwordHash, NEWID(), 1);`);
          return profile(recordset[0]);
        } catch (error) {
          if ([2601, 2627].includes(error.number)) {
            throw new ApiError(409, "admin-username-exists", "That admin username is already registered.");
          }
          throw error;
        }
      });
    },

    async remove(session, id) {
      requireSuperAdmin(session);
      if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
        throw new ApiError(400, "invalid-admin-id", "Invalid admin account.");

      return changeDirectory(session, async (transaction, accounts, actor) => {
        const target = accounts.find(account => account.Id.toLowerCase() === id.toLowerCase());
        if (!target) throw new ApiError(404, "admin-user-not-found", "The admin account is no longer active.");
        if (target.Role === "SUPER_ADMIN" && accounts.filter(account => account.Role === "SUPER_ADMIN").length === 1)
          throw new ApiError(409, "last-super-admin", "The last Super Admin cannot be deleted.");
        if (actor.Id === target.Id)
          throw new ApiError(409, "cannot-delete-self", "You cannot delete your own admin account.");

        await transaction.request()
          .input("id", sql.UniqueIdentifier, target.Id)
          .query(`UPDATE dbo.SmartRoomAdmins
            SET IsActive = 0, SessionVersion = NEWID(), UpdatedAt = SYSUTCDATETIME()
            WHERE Id = @id;`);
        return { id: target.Id, deleted: true };
      });
    },
  };
}

module.exports = { createSqlAdminUserService };
