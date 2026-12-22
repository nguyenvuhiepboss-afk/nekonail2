ALTER TABLE appointments ADD COLUMN customer_name TEXT;
ALTER TABLE appointments ADD COLUMN customer_name_search TEXT;

UPDATE appointments
SET (customer_name, customer_name_search) = (
    SELECT full_name, name_search FROM customers WHERE id = appointments.customer_id
);

-- Capture the name at insertion, including writes from older Admin versions.
CREATE TRIGGER appointments_capture_customer_name AFTER INSERT ON appointments
BEGIN
    UPDATE appointments
    SET (customer_name, customer_name_search) = (
        SELECT full_name, name_search FROM customers WHERE id = NEW.customer_id
    )
    WHERE id = NEW.id;
END;
