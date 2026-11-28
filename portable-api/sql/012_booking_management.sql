-- Run in the target database. For isolated development, select SmartRoomLocal.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.Bookings', N'U') IS NULL OR COL_LENGTH(N'dbo.Bookings', N'ActualEndTime') IS NULL
  THROW 51000, 'Apply the booking schema and ActualEndTime migration first.', 1;

IF COL_LENGTH(N'dbo.Bookings', N'BookingVersion') IS NULL
  ALTER TABLE dbo.Bookings ADD BookingVersion rowversion NOT NULL;

IF OBJECT_ID(N'dbo.BookingManagementActions', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.BookingManagementActions (
    BookingId nvarchar(128) NOT NULL,
    RequestId uniqueidentifier NOT NULL,
    ActorUid nvarchar(128) NOT NULL,
    Action nvarchar(20) NOT NULL,
    ExpectedVersion char(16) NOT NULL,
    OriginalStartTime datetime2 NOT NULL,
    OriginalEndTime datetime2 NOT NULL,
    EventId uniqueidentifier NOT NULL,
    ResultJson nvarchar(max) NOT NULL,
    NotificationPayload nvarchar(max) NOT NULL,
    NotificationState nvarchar(20) NOT NULL DEFAULT N'queued',
    ClaimedAt datetime2 NULL,
    CompletedAt datetime2 NULL,
    CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_BookingManagementActions PRIMARY KEY (BookingId, RequestId),
    CONSTRAINT UQ_BookingManagementActions_EventId UNIQUE (EventId),
    CONSTRAINT CK_BookingManagementActions_Action CHECK (Action IN (N'cancel', N'end-early')),
    CONSTRAINT CK_BookingManagementActions_State CHECK (NotificationState IN (N'queued', N'processing', N'accepted', N'failed', N'uncertain'))
  );
  CREATE INDEX IX_BookingManagementActions_Queue ON dbo.BookingManagementActions (NotificationState, CreatedAt);
END;

IF DATABASE_PRINCIPAL_ID(N'SmartroomIT') IS NOT NULL
  GRANT SELECT, INSERT, UPDATE ON dbo.BookingManagementActions TO SmartroomIT;
IF DB_NAME() = N'SmartRoomLocal' AND DATABASE_PRINCIPAL_ID(N'smartroom_local_dev') IS NOT NULL
  GRANT SELECT, INSERT, UPDATE ON dbo.BookingManagementActions TO smartroom_local_dev;

COMMIT TRANSACTION;
