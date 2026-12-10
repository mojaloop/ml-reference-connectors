// Jest setup: load the example environment so unit tests run on a fresh checkout
// without needing to create a .env file first. Values already set in the
// environment take precedence (dotenv does not override).
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env.example') });
