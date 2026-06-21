-- Migration 002: Remove fcm_token — push notifications now handled by OneSignal (external_id = user UUID)
ALTER TABLE users DROP COLUMN IF EXISTS fcm_token;
