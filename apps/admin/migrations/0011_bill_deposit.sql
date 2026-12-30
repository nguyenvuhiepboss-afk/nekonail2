ALTER TABLE bills ADD COLUMN deposit_vnd INTEGER CHECK (deposit_vnd BETWEEN 0 AND total_amount_vnd);

-- Effective bills lock their appointment, so its current deposit can be captured.
UPDATE bills
SET deposit_vnd = appointments.deposit_vnd
FROM appointments
WHERE bills.appointment_id = appointments.id
    AND bills.status IN ('pending', 'approved')
    AND appointments.deposit_vnd <= bills.total_amount_vnd;

CREATE TRIGGER bills_preserve_deposit BEFORE UPDATE OF deposit_vnd ON bills
WHEN NEW.deposit_vnd IS NOT OLD.deposit_vnd
BEGIN
    SELECT RAISE(ABORT, 'BILL_IMMUTABLE');
END;
