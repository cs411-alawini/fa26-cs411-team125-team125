-- Apply to an existing database before enabling POST /api/users.
-- Saved_Route references this key. Suspend checks only on this DDL connection.
SET @previous_foreign_key_checks = @@SESSION.foreign_key_checks;
SET SESSION foreign_key_checks = 0;
ALTER TABLE Users MODIFY COLUMN user_id INT NOT NULL AUTO_INCREMENT;
SET SESSION foreign_key_checks = @previous_foreign_key_checks;
