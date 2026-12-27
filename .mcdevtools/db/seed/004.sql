-- Seed data for the schema as of changelog 004, which added ANIMATION_INSTANCES. The rows use their own animation
-- context, so no dev server spawns them: they are there for migrations and queries to have data to work on.

BEGIN;

INSERT INTO ANIMATION_INSTANCES
    (id, name, context, model, world, x, y, z, yaw, pitch, scale, visible_to, triggers, enabled)
VALUES
    (md5('animation-seed-fountain')::uuid, 'fountain', 'seed', 'fountain', 'world',
     10.5, 56, -4.5, 0, 0, 1, 'all', NULL, true),
    (md5('animation-seed-door')::uuid, 'staff door', 'seed', 'door', 'world',
     -20, 57, 12, 90, 0, 1, 'permission:paradisu.seed.staff',
     '[{"type":"proximity","clip":"open","radius":4,"cooldown":2}]', false);

COMMIT;
