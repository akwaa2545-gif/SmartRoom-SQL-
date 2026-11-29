-- Select the intended Portable SQL database before running this migration.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'dbo.Bookings', N'BookingVersion') IS NULL
  THROW 51000, 'Apply the booking management migration before migration 015.', 1;

IF OBJECT_ID(N'dbo.BookingRescheduleHistory', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.BookingRescheduleHistory (
    BookingId nvarchar(128) NOT NULL,
    BookingVersion binary(8) NOT NULL,
    PreviousVersion binary(8) NOT NULL,
    ChangedBy nvarchar(128) NOT NULL,
    PreviousRoomId nvarchar(128) NOT NULL,
    PreviousStartTime datetime2 NOT NULL,
    PreviousEndTime datetime2 NOT NULL,
    RoomId nvarchar(128) NOT NULL,
    StartTime datetime2 NOT NULL,
    EndTime datetime2 NOT NULL,
    ChangedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_BookingRescheduleHistory PRIMARY KEY (BookingId, BookingVersion)
  );
END;

IF DATABASE_PRINCIPAL_ID(N'SmartroomIT') IS NOT NULL
  GRANT SELECT, INSERT ON dbo.BookingRescheduleHistory TO SmartroomIT;
IF DB_NAME() = N'SmartRoomLocal' AND DATABASE_PRINCIPAL_ID(N'smartroom_local_dev') IS NOT NULL
  GRANT SELECT, INSERT ON dbo.BookingRescheduleHistory TO smartroom_local_dev;

-- The local preview queue keeps its original events and can add a new reminder
-- for a rescheduled interval. A NULL version identifies the original delivery.
IF DB_NAME() = N'SmartRoomLocal' AND OBJECT_ID(N'dbo.BookingNotificationEvents', N'U') IS NOT NULL
BEGIN
  IF COL_LENGTH(N'dbo.BookingNotificationEvents', N'ScheduleVersion') IS NULL
    ALTER TABLE dbo.BookingNotificationEvents ADD ScheduleVersion char(16) NULL;
  IF OBJECT_ID(N'dbo.UQ_BookingNotificationEvents_BookingType', N'UQ') IS NOT NULL
    ALTER TABLE dbo.BookingNotificationEvents DROP CONSTRAINT UQ_BookingNotificationEvents_BookingType;
  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.BookingNotificationEvents')
    AND name=N'UX_BookingNotificationEvents_Occurrence')
    EXEC(N'CREATE UNIQUE INDEX UX_BookingNotificationEvents_Occurrence
      ON dbo.BookingNotificationEvents (BookingId, EventType, ScheduleVersion);');
END;

COMMIT TRANSACTION;
