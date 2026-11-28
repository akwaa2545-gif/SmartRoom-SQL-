-- Phase 5A is restricted to the isolated development database.
IF DB_NAME() <> N'SmartRoomLocal'
  THROW 51000, 'Apply this migration only to SmartRoomLocal.', 1;

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.BookingNotificationEvents', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.BookingNotificationEvents (
    EventId nvarchar(90) NOT NULL CONSTRAINT PK_BookingNotificationEvents PRIMARY KEY,
    BookingId nvarchar(128) NOT NULL,
    EventType nvarchar(24) NOT NULL,
    Language nvarchar(5) NOT NULL,
    Status nvarchar(16) NOT NULL,
    CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    ClaimedAt datetime2 NULL,
    CompletedAt datetime2 NULL,
    CONSTRAINT UQ_BookingNotificationEvents_BookingType UNIQUE (BookingId, EventType),
    CONSTRAINT CK_BookingNotificationEvents_Type CHECK (EventType IN (N'booking_confirmation', N'booking_reminder')),
    CONSTRAINT CK_BookingNotificationEvents_Status CHECK (Status IN (N'queued', N'processing', N'accepted', N'cancelled', N'uncertain'))
  );
  CREATE INDEX IX_BookingNotificationEvents_Queue
    ON dbo.BookingNotificationEvents (Status, CreatedAt, EventId);
END;

IF DATABASE_PRINCIPAL_ID(N'smartroom_local_dev') IS NOT NULL
  GRANT SELECT, INSERT, UPDATE ON dbo.BookingNotificationEvents TO smartroom_local_dev;

COMMIT TRANSACTION;
