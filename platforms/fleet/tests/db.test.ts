import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROOT } from './fixtures';

/**
 * Real PostgreSQL (PGlite/WASM) executing the production migrations + seed.
 * Supabase's `auth` schema and API roles are stubbed so the same RLS policies can be exercised.
 */
let db: PGlite;
const sql = (f: string) => readFileSync(join(ROOT, 'supabase', f), 'utf8');

const U = {
  admin: '00000000-0000-0000-0000-0000000000a1',
  manager: '00000000-0000-0000-0000-0000000000a2',
  viewer: '00000000-0000-0000-0000-0000000000a3',
  driver1: '00000000-0000-0000-0000-0000000000d1',
  driver2: '00000000-0000-0000-0000-0000000000d2',
  hse: '00000000-0000-0000-0000-0000000000a4',
};
const DR1 = '11111111-1111-1111-1111-111111111111';
const DR2 = '22222222-2222-2222-2222-222222222222';

async function as(user: string | null, fn: () => Promise<void>) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'};`);
  try {
    await fn();
  } finally {
    await db.exec('reset role;');
  }
}
const q = async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows as any[];
const denied = async (text: string) => {
  let err: any = null;
  try {
    await db.query(text);
  } catch (e) {
    err = e;
  }
  return err;
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
  `);
  await db.exec(sql('migrations/0001_schema.sql').replace('create extension if not exists pgcrypto;', ''));
  await db.exec(sql('migrations/0002_rls.sql'));
  await db.exec(sql('seed.sql'));
  await db.exec(`
    insert into public.drivers(id, full_name, whatsapp_number) values ('${DR1}', 'Driver One', '966555000001'), ('${DR2}', 'Driver Two', '966555000002');
    insert into public.users_profiles(id, full_name, email, role, driver_id) values
      ('${U.admin}', 'Admin', 'admin@x.test', 'admin', null),
      ('${U.manager}', 'Manager', 'mgr@x.test', 'logistics_manager', null),
      ('${U.viewer}', 'Viewer', 'viewer@x.test', 'viewer', null),
      ('${U.hse}', 'HSE', 'hse@x.test', 'hse_inspector', null),
      ('${U.driver1}', 'D1', 'd1@x.test', 'driver', '${DR1}'),
      ('${U.driver2}', 'D2', 'd2@x.test', 'driver', '${DR2}');
    update public.equipment set assigned_driver_id = '${DR1}' where np_number = '1172';
    update public.equipment set assigned_driver_id = '${DR2}' where np_number = '1174';
  `);
});
afterAll(async () => db?.close());

describe('schema + seed', () => {
  it('loads the 17-row seed with NP kept as text and leading zeros', async () => {
    expect((await q('select count(*)::int c from public.equipment'))[0].c).toBe(17);
    expect((await q("select np_number from public.equipment where np_number in ('0880','0887') order by 1")).map((r) => r.np_number)).toEqual(['0880', '0887']);
    expect((await q("select data_type from information_schema.columns where table_name='equipment' and column_name='np_number'"))[0].data_type).toBe('text');
    expect((await q("select count(*)::int c from public.tuv_certificates where data_quality_status='valid_date'"))[0].c).toBe(15);
  });
  it('has all 23 required tables with RLS enabled', async () => {
    const required = ['equipment','equipment_types','drivers','operators','projects','sites','equipment_assignments','tuv_certificates','inspections','maintenance_records','equipment_status_history','equipment_locations','location_permissions','driver_checkins','whatsapp_messages','notification_templates','notification_logs','sharepoint_sync_logs','equipment_documents','import_batches','audit_logs','users_profiles','system_settings'];
    const rows = await q("select relname, relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'");
    for (const t of required) expect(rows.find((r) => r.relname === t)?.relrowsecurity, t).toBe(true);
  });
  it('seed is idempotent', async () => {
    await db.exec(sql('seed.sql'));
    expect((await q('select count(*)::int c from public.equipment'))[0].c).toBe(17);
  });
  it('rejects duplicate NP numbers and a second current certificate', async () => {
    expect((await denied("insert into public.equipment(np_number, description, equipment_type) values ('1172','dup','x')"))?.message).toMatch(/unique|duplicate/i);
    const eq = (await q("select id from public.equipment where np_number='1172'"))[0].id;
    expect((await denied(`insert into public.tuv_certificates(equipment_id, data_quality_status, is_current) values ('${eq}','valid_date', true)`))?.message).toMatch(/unique|duplicate/i);
  });
});

describe('row level security', () => {
  it('unauthenticated (anon) has no access', async () => {
    await as(null, async () => {
      expect((await denied('select * from public.equipment'))?.message).toMatch(/permission denied/i);
    });
  });
  it('viewer reads fleet data but not drivers, locations, messages or logs', async () => {
    await as(U.viewer, async () => {
      expect((await q('select count(*)::int c from public.equipment'))[0].c).toBe(17);
      expect((await q('select count(*)::int c from public.drivers'))[0].c).toBe(0);
      expect((await q('select count(*)::int c from public.equipment_locations'))[0].c).toBe(0);
      expect((await q('select count(*)::int c from public.whatsapp_messages'))[0].c).toBe(0);
      expect((await q('select count(*)::int c from public.audit_logs'))[0].c).toBe(0);
    });
  });
  it('viewer cannot modify anything', async () => {
    await as(U.viewer, async () => {
      expect((await db.query("update public.equipment set notes='x' where np_number='1172'")).affectedRows).toBe(0);
      expect((await denied("insert into public.projects(code,name) values ('X','X')"))?.message).toMatch(/row-level security/i);
    });
  });
  it('driver sees only the equipment and the profile assigned to them', async () => {
    await as(U.driver1, async () => {
      expect((await q('select np_number from public.equipment')).map((r) => r.np_number)).toEqual(['1172']);
      expect((await q('select id from public.drivers')).map((r) => r.id)).toEqual([DR1]);
    });
  });
  it('only admin/logistics manager can add equipment', async () => {
    await as(U.hse, async () => {
      expect((await denied("insert into public.equipment(np_number, description, equipment_type) values ('9001','x','x')"))?.message).toMatch(/row-level security/i);
    });
    await as(U.manager, async () => {
      await db.query("insert into public.equipment(np_number, description, equipment_type) values ('9001','x','x')");
    });
    await db.exec("delete from public.equipment where np_number='9001'");
  });
});

describe('location privacy & consent', () => {
  const eq1172 = () => q("select id from public.equipment where np_number='1172'").then((r) => r[0].id as string);

  it('driver location is rejected without consent', async () => {
    const eq = await eq1172();
    await as(U.driver1, async () => {
      expect((await denied(`insert into public.equipment_locations(equipment_id, driver_id, latitude, longitude, source) values ('${eq}','${DR1}', 17.5, 44.1, 'driver_web_checkin')`))?.message).toMatch(/row-level security/i);
    });
  });
  it('driver can grant consent, then report a location; withdrawing consent blocks it again', async () => {
    const eq = await eq1172();
    let permId = '';
    await as(U.driver1, async () => {
      permId = (await q(`insert into public.location_permissions(driver_id, granted, purpose, scope, channel, policy_version, retention_days, granted_at) values ('${DR1}', true, 'equipment location', 'single_report', 'web', '2026-11', 90, now()) returning id`))[0].id;
      await db.query(`insert into public.equipment_locations(equipment_id, driver_id, latitude, longitude, source, permission_id, expires_at) values ('${eq}','${DR1}', 17.5, 44.1, 'driver_web_checkin', '${permId}', now() - interval '1 day')`);
      await db.query(`update public.location_permissions set granted=false, revoked_at=now(), version=version where id='${permId}'`);
      expect((await denied(`insert into public.equipment_locations(equipment_id, driver_id, latitude, longitude, source) values ('${eq}','${DR1}', 17.6, 44.2, 'driver_web_checkin')`))?.message).toMatch(/row-level security/i);
    });
  });
  it("a driver cannot read another driver's data or grant consent for them", async () => {
    await as(U.driver2, async () => {
      expect((await q('select count(*)::int c from public.equipment_locations'))[0].c).toBe(0);
      expect((await denied(`insert into public.location_permissions(driver_id, granted, purpose, scope, channel, policy_version, retention_days) values ('${DR1}', true, 'x', 'single_report','web','1',90)`))?.message).toMatch(/row-level security/i);
    });
  });
  it('manager manual location update works without driver consent', async () => {
    const eq = await eq1172();
    await as(U.manager, async () => {
      await db.query(`insert into public.equipment_locations(equipment_id, latitude, longitude, source) values ('${eq}', 17.49, 44.13, 'manual')`);
    });
  });
  it('viewers/HSE cannot read locations; audit log never stores coordinates', async () => {
    await as(U.hse, async () => expect((await q('select count(*)::int c from public.equipment_locations'))[0].c).toBe(0));
    const logs = await q("select detail from public.audit_logs where entity='equipment_locations'");
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toMatch(/17\.49|44\.13|latitude/);
  });
  it('retention purge removes expired points', async () => {
    const before = (await q('select count(*)::int c from public.equipment_locations'))[0].c;
    const out = (await q('select app.purge_expired() r'))[0].r;
    expect(out.locations_deleted).toBe(1);
    expect((await q('select count(*)::int c from public.equipment_locations'))[0].c).toBe(before - 1);
  });
});

describe('audit trail, versioning, safety hold', () => {
  it('audit log is append-only for authenticated users', async () => {
    await as(U.manager, async () => {
      await db.query("insert into public.audit_logs(action, entity) values ('export','report')");
      expect((await denied("update public.audit_logs set action='x'"))?.message).toMatch(/permission denied/i);
      expect((await denied('delete from public.audit_logs'))?.message).toMatch(/permission denied/i);
    });
  });
  it('db triggers record who changed equipment', async () => {
    await as(U.manager, async () => {
      await db.query("update public.equipment set notes='checked' where np_number='1174'");
    });
    const a = await q("select user_label, action from public.audit_logs where entity='equipment' and action='UPDATE' order by at desc limit 1");
    expect(a[0]).toMatchObject({ user_label: 'mgr@x.test', action: 'UPDATE' });
  });
  it('stale writes fail with a version conflict instead of overwriting', async () => {
    const row = (await q("select id, version from public.equipment where np_number='1099'"))[0];
    await db.query(`update public.equipment set notes='first' where id='${row.id}' and version=${row.version}`);
    const err = await denied(`update public.equipment set notes='stale', version=${row.version} where id='${row.id}'`);
    expect(err?.message).toMatch(/version_conflict/);
    expect((await q(`select notes, version from public.equipment where id='${row.id}'`))[0]).toMatchObject({ notes: 'first', version: row.version + 1 });
  });
  it('status history is written automatically', async () => {
    await db.exec("update public.equipment set operational_status='working' where np_number='1295'");
    const h = await q("select from_status, to_status from public.equipment_status_history h join public.equipment e on e.id=h.equipment_id where e.np_number='1295'");
    expect(h).toEqual([{ from_status: 'unknown', to_status: 'working' }]);
  });
  it('an open critical safety issue blocks moving equipment to an operable state at DB level', async () => {
    const id = (await q("select id from public.equipment where np_number='1099'"))[0].id;
    await db.exec(`insert into public.safety_issues(equipment_id, severity, status, description) values ('${id}','critical','open','brake failure')`);
    expect((await denied("update public.equipment set operational_status='available' where np_number='1099'"))?.message).toMatch(/safety_hold/);
    await db.exec(`update public.safety_issues set status='closed', closed_at=now(), version=version where equipment_id='${id}'`);
    await db.exec("update public.equipment set operational_status='available' where np_number='1099'");
  });
  it('duplicate WhatsApp webhook ids and notification dedupe keys are rejected', async () => {
    await db.exec("insert into public.whatsapp_messages(wa_message_id, direction, message_type) values ('wamid.A','inbound','text')");
    expect((await denied("insert into public.whatsapp_messages(wa_message_id, direction, message_type) values ('wamid.A','inbound','text')"))?.message).toMatch(/unique|duplicate/i);
    await db.exec("insert into public.notification_logs(type, channel, recipient, dedupe_key, status) values ('tuv','email','a@b.co','k1','sent')");
    expect((await denied("insert into public.notification_logs(type, channel, recipient, dedupe_key, status) values ('tuv','email','a@b.co','k1','sent')"))?.message).toMatch(/unique|duplicate/i);
  });
  it('roles: only admin can change settings and users', async () => {
    await as(U.manager, async () => {
      expect((await db.query("update public.system_settings set value='{}'::jsonb")).affectedRows).toBe(0);
      expect((await db.query("update public.users_profiles set role='admin' where id='" + U.viewer + "'")).affectedRows).toBe(0);
    });
    await as(U.admin, async () => {
      expect((await db.query("update public.users_profiles set role='viewer' where id='" + U.viewer + "'")).affectedRows).toBe(1);
    });
  });
});
