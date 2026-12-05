CREATE TABLE IF NOT EXISTS Saved_Route_Deletion_Audit (
  audit_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  route_id INT NOT NULL,
  user_id INT NOT NULL,
  origin_airport VARCHAR(10) NOT NULL,
  destination_airport VARCHAR(10) NOT NULL,
  airline_id INT DEFAULT NULL,
  target_price DECIMAL(10,2) DEFAULT NULL,
  note VARCHAR(255) DEFAULT NULL,
  deleted_at DATETIME NOT NULL,
  PRIMARY KEY (audit_id),
  KEY idx_saved_route_deletion_user_time (user_id, deleted_at)
);

DROP TRIGGER IF EXISTS trg_saved_route_after_delete;

DELIMITER $$
CREATE TRIGGER trg_saved_route_after_delete
AFTER DELETE ON Saved_Route
FOR EACH ROW
BEGIN
  IF OLD.note IS NULL OR TRIM(OLD.note) = '' THEN
    INSERT INTO Saved_Route_Deletion_Audit
      (route_id, user_id, origin_airport, destination_airport,
       airline_id, target_price, note, deleted_at)
    VALUES
      (OLD.route_id, OLD.user_id, OLD.origin_airport, OLD.destination_airport,
       OLD.airline_id, OLD.target_price, NULL, UTC_TIMESTAMP());
  ELSE
    INSERT INTO Saved_Route_Deletion_Audit
      (route_id, user_id, origin_airport, destination_airport,
       airline_id, target_price, note, deleted_at)
    VALUES
      (OLD.route_id, OLD.user_id, OLD.origin_airport, OLD.destination_airport,
       OLD.airline_id, OLD.target_price, OLD.note, UTC_TIMESTAMP());
  END IF;
END$$
DELIMITER ;