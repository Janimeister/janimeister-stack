ALTER TABLE `two_factor` ADD `enabled_at` integer;--> statement-breakpoint
UPDATE `two_factor` SET `enabled_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `verified` = 1;
