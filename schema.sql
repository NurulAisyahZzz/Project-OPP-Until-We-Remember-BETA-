CREATE DATABASE IF NOT EXISTS until_we_remember CHARACTER SET utf8mb4;
USE until_we_remember;

CREATE TABLE IF NOT EXISTS characters (
  code VARCHAR(30) PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  max_hp INT NOT NULL,
  suit ENUM('SPADE','HEART','DIAMOND','CLUB') NOT NULL,
  special_cooldown INT NOT NULL,
  sprite_folder VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS loot_table (
  id INT AUTO_INCREMENT PRIMARY KEY,
  support_code VARCHAR(30) NOT NULL,
  outcome VARCHAR(30) NOT NULL,
  effect_type ENUM('heal','buff','bomb','nothing') NOT NULL,
  value INT NOT NULL DEFAULT 0,
  weight INT NOT NULL,
  is_good BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS save_data (
  id INT AUTO_INCREMENT PRIMARY KEY,
  player_name VARCHAR(50) NOT NULL,
  slot TINYINT NOT NULL DEFAULT 1,
  stage INT NOT NULL DEFAULT 1,
  party_json JSON NOT NULL,
  clown_bad_streak INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_player_slot (player_name, slot)
);

CREATE TABLE IF NOT EXISTS lore_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  stage INT NOT NULL,
  title VARCHAR(100) NOT NULL,
  body TEXT NOT NULL
);

-- Data awal. Suit, HP, dan cooldown di bawah hanya contoh: ubah sesuai desainmu.
INSERT INTO characters (code, name, max_hp, suit, special_cooldown, sprite_folder) VALUES
  ('colombina', 'Colombina', 100, 'SPADE',   30, 'assets/colombina'),
  ('harleyquin', 'Harleyquin', 90, 'DIAMOND', 20, 'assets/harleyquin')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO loot_table (support_code, outcome, effect_type, value, weight, is_good) VALUES
  ('clown', 'pie_apel',  'heal',    30, 40, TRUE),
  ('clown', 'buff_atk',  'buff',    20, 20, TRUE),
  ('clown', 'zonk',      'nothing',  0, 25, FALSE),
  ('clown', 'bom',       'bomb',    15, 15, FALSE);

INSERT INTO lore_entries (stage, title, body) VALUES
  (1, 'Cahaya pertama', 'Placeholder: isi dengan potongan memori jiwa kesepian pertama.');

ALTER TABLE characters
  ADD COLUMN number TINYINT NOT NULL DEFAULT 0 AFTER code,
  ADD COLUMN color VARCHAR(7) NOT NULL DEFAULT '#888888' AFTER suit;
UPDATE characters SET number=1, color='#C0392B', sprite_folder='assets/01_colombina' WHERE code='colombina';
UPDATE characters SET number=2, color='#E67E22', sprite_folder='assets/02_harleyquin' WHERE code='harleyquin';