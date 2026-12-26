-- Staff Tracker: ដំឡើង database ថ្មី (run តែម្តងលើ database ទទេ)
SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS mytrackerapp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mytrackerapp;
CREATE TABLE departments (id INT AUTO_INCREMENT PRIMARY KEY, name_en VARCHAR(100) NOT NULL UNIQUE, name_kh VARCHAR(100) NOT NULL);
INSERT INTO departments (name_en, name_kh) VALUES ('Human Resources','ធនធានមនុស្ស'),('Finance','ហិរញ្ញវត្ថុ'),
 ('Operations','ប្រតិបត្តិការ'),('IT','បច្ចេកវិទ្យា'),('Sales','លក់'),('Logistics','ដឹកជញ្ជូន');
CREATE TABLE employees (
  id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL, name_kh VARCHAR(100), position VARCHAR(100),
  email VARCHAR(150), phone VARCHAR(20), gender ENUM('M','F'), dob DATE, national_id VARCHAR(20), address VARCHAR(255),
  department_id INT, manager_id INT, join_date DATE,
  employment_type ENUM('Full-time','Part-time','Contract','Intern') DEFAULT 'Full-time',
  work_schedule VARCHAR(20) DEFAULT '08:00-17:00', photo_path VARCHAR(255),
  is_active TINYINT(1) NOT NULL DEFAULT 1, left_date DATE,
  emergency_name VARCHAR(100), emergency_relation VARCHAR(30), emergency_phone VARCHAR(20),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (manager_id) REFERENCES employees(id) ON DELETE SET NULL);
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','employee') NOT NULL DEFAULT 'employee', employee_id INT UNIQUE,
  status ENUM('active','locked') NOT NULL DEFAULT 'active', failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE, password_changed_at DATETIME, last_login_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL);
CREATE TABLE attendance (
  id INT AUTO_INCREMENT PRIMARY KEY, employee_id INT NOT NULL, work_date DATE NOT NULL, check_in TIME, check_out TIME,
  check_in_method VARCHAR(20), check_in_dist SMALLINT, check_out_method VARCHAR(20), check_out_dist SMALLINT,
  approval_status VARCHAR(10) NOT NULL DEFAULT 'approved', flagged_no_qr TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('Present','Late','Absent','Checked-Out') NOT NULL DEFAULT 'Absent', UNIQUE (employee_id, work_date),
  INDEX idx_att_date (work_date),
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE);
CREATE TABLE leave_requests (
  id INT AUTO_INCREMENT PRIMARY KEY, employee_id INT NOT NULL, leave_type VARCHAR(30) NOT NULL DEFAULT 'Annual',
  start_date DATE NOT NULL, end_date DATE NOT NULL, reason VARCHAR(255),
  guarantor_name VARCHAR(100), guarantor_relation VARCHAR(40), guarantor_phone VARCHAR(30), handover_to VARCHAR(100), contact_phone VARCHAR(30), days DECIMAL(4,1) NULL, half_day VARCHAR(2) NULL,
  status ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE);
CREATE TABLE login_logs (id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL,
  action ENUM('login','failed','password_change','created') NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ip VARCHAR(45) NULL, ua VARCHAR(200) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE overtime_requests (
  id INT AUTO_INCREMENT PRIMARY KEY, employee_id INT NOT NULL, work_date DATE NOT NULL, hours DECIMAL(4,1) NOT NULL,
  reason VARCHAR(255), status ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
  decided_by INT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (employee_id, work_date), INDEX (work_date),
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE);
CREATE TABLE leave_balances (
  employee_id INT NOT NULL, year SMALLINT NOT NULL, leave_type VARCHAR(30) NOT NULL, total_days DECIMAL(4,1) NOT NULL,
  PRIMARY KEY (employee_id, year, leave_type),
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE);
CREATE TABLE calendar_events (
  id INT AUTO_INCREMENT PRIMARY KEY, event_date DATE NOT NULL, event_time TIME,
  type ENUM('event','holiday') NOT NULL DEFAULT 'event', title_en VARCHAR(150) NOT NULL, title_kh VARCHAR(150),
  INDEX (event_date));
CREATE TABLE settings (k VARCHAR(40) PRIMARY KEY, v VARCHAR(255) NOT NULL);
-- ទិន្នន័យ settings (radius, qr_secret) ត្រូវបង្កើតដោយ server.js ពេល start ដំបូង


-- កំណត់ត្រាស្កេន QR (GPS/IP/selfie) — server.js ក៏បង្កើតដោយស្វ័យប្រវត្តិពេល start
CREATE TABLE IF NOT EXISTS scan_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NULL, action VARCHAR(8) NULL, result VARCHAR(20) NOT NULL,
  lat DECIMAL(10,7) NULL, lng DECIMAL(10,7) NULL, accuracy INT NULL, distance INT NULL,
  ip VARCHAR(45) NULL, selfie VARCHAR(80) NULL, method VARCHAR(20) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_scan_emp (employee_id), INDEX idx_scan_time (created_at)
) CHARACTER SET utf8mb4;