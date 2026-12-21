-- Older rows fall back to the customer profile. New bookings retain the submitted name.
ALTER TABLE appointments ADD COLUMN booking_name TEXT CHECK (length(trim(booking_name)) > 0);
ALTER TABLE appointments ADD COLUMN booking_name_search TEXT CHECK (length(trim(booking_name_search)) > 0);

-- customer_id still supplies the contact phone. A different name does not establish profile ownership.
ALTER TABLE appointments ADD COLUMN profile_matches_booking INTEGER NOT NULL DEFAULT 1
    CHECK (profile_matches_booking IN (0, 1)
        AND (booking_name IS NULL) = (booking_name_search IS NULL)
        AND (profile_matches_booking = 1 OR booking_name IS NOT NULL));
