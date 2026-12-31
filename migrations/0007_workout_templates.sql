CREATE TABLE `routine` (
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`exercises` text NOT NULL,
	PRIMARY KEY(`user_id`, `name`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
