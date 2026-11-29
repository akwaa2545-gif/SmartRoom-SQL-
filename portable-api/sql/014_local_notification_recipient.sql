-- Bind local simulated callbacks to the recipient recorded at delivery.
IF DB_NAME() <> N'SmartRoomLocal'
  THROW 51000, 'Apply this migration only to SmartRoomLocal.', 1;
IF OBJECT_ID(N'dbo.BookingNotificationEvents', N'U') IS NULL
  THROW 51000, 'Apply migration 013 before migration 014.', 1;

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'dbo.BookingNotificationEvents', N'RecipientEmail') IS NULL
  ALTER TABLE dbo.BookingNotificationEvents ADD RecipientEmail nvarchar(254) NULL;

COMMIT TRANSACTION;
