-- Run this script once in MySQL Workbench (as root) to provision the local
-- CloudSpace database and least-privilege application user.

CREATE DATABASE IF NOT EXISTS cloudspace
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'cloudspace_app'@'localhost' IDENTIFIED BY 'CloudSpaceDb!2026';
CREATE USER IF NOT EXISTS 'cloudspace_app'@'127.0.0.1' IDENTIFIED BY 'CloudSpaceDb!2026';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
  ON cloudspace.* TO 'cloudspace_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
  ON cloudspace.* TO 'cloudspace_app'@'127.0.0.1';

FLUSH PRIVILEGES;

USE cloudspace;
SHOW TABLES;
