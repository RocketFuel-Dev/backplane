import { DatabaseSync } from 'node:sqlite';
import { hardwareDefinition, hardwareProfileId } from './hardware-definitions';

/**
 * The combined starting schema (version 19): every table the model uses, as one definition instead of the
 * v1–v18 chain. A database from before it can't be opened. Later changes are numbered migrations after 19.
 *
 * Revisions are kept only where something reads them: sites and circuits (their forms refuse a stale save), cable
 * stock (it numbers its movements) and network setups (child identities record when they were created and
 * retired). The foreign keys, UNIQUE and CHECK constraints and the triggers below are the safety net under the
 * domain functions.
 */
export const SCHEMA_VERSION = 19;

const slotKeys = hardwareDefinition.slots.map(s => `'${s.key}'`).join(',');
const text = (column: string, max: number, min = 1) => `CHECK(instr(${column},char(0))=0 AND length(${column}) BETWEEN ${min} AND ${max})`;
const counter = (column: string, min = 1) => `CHECK(typeof(${column})='integer' AND ${column} BETWEEN ${min} AND 9007199254740991)`;
const restrict = 'ON UPDATE RESTRICT ON DELETE RESTRICT';

export function createSchema(db: DatabaseSync): void {
  db.exec(`
    -- Every change: a user action or a stored secret (by name).
    CREATE TABLE change_log (
      id TEXT PRIMARY KEY NOT NULL,
      request TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Sites and their panels.
    CREATE TABLE sites (
      id TEXT PRIMARY KEY NOT NULL,
      code TEXT,
      name TEXT NOT NULL CHECK(length(trim(name)) > 0),
      revision INTEGER NOT NULL CHECK(revision >= 1),
      archived_at TEXT, archive_reason TEXT CHECK(archive_reason IS NULL OR archived_at IS NOT NULL)
    );
    CREATE UNIQUE INDEX sites_code ON sites(code COLLATE NOCASE) WHERE code IS NOT NULL;
    CREATE TABLE site_details (
      site_id TEXT PRIMARY KEY NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      display_name TEXT, location TEXT, status TEXT, deployed_date TEXT,
      facility_provider TEXT, facility_id TEXT, facility_address TEXT, cage TEXT, cabinet TEXT, demarc_panel TEXT,
      rack_location TEXT, rack_height TEXT, rack_width TEXT, rack_depth TEXT,
      power_circuit_type TEXT, power_circuit_specification TEXT, pdu_model TEXT, pdu_outlet_type TEXT, pdu_rack_position TEXT,
      router_ip TEXT
    );
    CREATE TABLE panels (
      id TEXT PRIMARY KEY NOT NULL,
      site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      name TEXT NOT NULL CHECK(length(trim(name)) > 0),
      rack_unit TEXT, connector_type TEXT, naming TEXT
    );
    CREATE TABLE ports (
      id TEXT PRIMARY KEY NOT NULL,
      panel_id TEXT NOT NULL REFERENCES panels(id) ON DELETE RESTRICT,
      label TEXT NOT NULL CHECK(length(trim(label)) > 0),
      UNIQUE(panel_id, label)
    );

    -- Circuits (fibers), their two sides, and where our side is delivered.
    CREATE TABLE circuits (
      id TEXT PRIMARY KEY NOT NULL,
      code TEXT,
      type TEXT NOT NULL CHECK(type IN ('wave', 'dia', 'dzx')),
      name TEXT NOT NULL CHECK(length(trim(name)) > 0),
      revision INTEGER NOT NULL CHECK(revision >= 1),
      archived_at TEXT, archive_reason TEXT CHECK(archive_reason IS NULL OR archived_at IS NOT NULL)
    );
    CREATE UNIQUE INDEX circuits_code ON circuits(code COLLATE NOCASE) WHERE code IS NOT NULL;
    CREATE TABLE circuit_details (
      circuit_id TEXT PRIMARY KEY NOT NULL REFERENCES circuits(id) ON DELETE RESTRICT,
      reference TEXT, provider TEXT, provider_reference TEXT, bandwidth TEXT, status TEXT, installed_date TEXT,
      partner_contact_name TEXT, partner_contact_title TEXT, partner_contact_phone TEXT, partner_contact_email TEXT,
      diversity TEXT, protection TEXT
    );
    CREATE TABLE endpoints (
      id TEXT PRIMARY KEY NOT NULL,
      circuit_id TEXT NOT NULL REFERENCES circuits(id) ON DELETE RESTRICT,
      slot TEXT NOT NULL CHECK(slot IN ('A', 'Z')),
      ownership TEXT NOT NULL CHECK(ownership IN ('owned', 'external')),
      site_id TEXT REFERENCES sites(id) ON DELETE RESTRICT,
      external_name TEXT,
      UNIQUE(circuit_id, slot),
      CHECK((ownership = 'owned' AND external_name IS NULL) OR (ownership = 'external' AND site_id IS NULL))
    );
    CREATE TABLE handoffs (
      id TEXT PRIMARY KEY NOT NULL,
      endpoint_id TEXT NOT NULL UNIQUE REFERENCES endpoints(id) ON DELETE RESTRICT
    );
    CREATE TABLE handoff_ports (
      handoff_id TEXT NOT NULL REFERENCES handoffs(id) ON DELETE RESTRICT,
      port_id TEXT NOT NULL UNIQUE REFERENCES ports(id) ON DELETE RESTRICT,
      PRIMARY KEY(handoff_id, port_id)
    );

    -- Models, stock locations, items and devices.
    CREATE TABLE part_models (
      id TEXT PRIMARY KEY NOT NULL, manufacturer TEXT, model TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('switch','converter','server','other')),
      category TEXT, specs TEXT
    );
    CREATE TABLE inventory_locations (
      id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, site_id TEXT REFERENCES sites(id) ON DELETE RESTRICT, name TEXT,
      UNIQUE(site_id),
      CHECK((kind = 'site' AND site_id IS NOT NULL AND name IS NULL) OR
        (kind = 'warehouse' AND site_id IS NULL AND name IS NOT NULL AND length(trim(name)) > 0))
    );
    CREATE TABLE assets (
      id TEXT PRIMARY KEY NOT NULL, part_model_id TEXT REFERENCES part_models(id) ON DELETE RESTRICT,
      serial TEXT, location_id TEXT REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      condition TEXT CHECK(condition IS NULL OR length(trim(condition)) BETWEEN 1 AND 1000)
    );
    CREATE TABLE inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
      from_location_id TEXT REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      to_location_id TEXT REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      action TEXT NOT NULL CHECK(action IN ('register','move','install')),
      basis TEXT NOT NULL CHECK(basis IN ('recorded','observed')), reason TEXT NOT NULL,
      change_id TEXT NOT NULL REFERENCES change_log(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
      created_at TEXT NOT NULL
    );
    CREATE TABLE inventory_movement_sources (
      movement_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_movements(id) ON DELETE RESTRICT,
      source_reference TEXT NOT NULL CHECK(length(trim(source_reference)) BETWEEN 1 AND 1000)
    );
    CREATE TABLE devices (
      id TEXT PRIMARY KEY NOT NULL REFERENCES assets(id) ON DELETE RESTRICT, name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('switch','converter','server','other')), profile TEXT NOT NULL,
      os_version TEXT, eos_image_url TEXT,
      unsupported_transceivers INTEGER NOT NULL DEFAULT 0 CHECK (unsupported_transceivers IN (0, 1)), transceiver_vendor TEXT,
      archived_at TEXT, archive_reason TEXT CHECK(archive_reason IS NULL OR archived_at IS NOT NULL),
      CHECK((kind = 'converter' AND profile = 'generic-converter-2port@1') OR (kind != 'converter' AND profile = 'manual-physical@1'))
    );
    CREATE TABLE device_ports (
      id TEXT PRIMARY KEY NOT NULL, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
      label TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal >= 0), UNIQUE(device_id,label), UNIQUE(device_id,ordinal)
    );
    CREATE TABLE device_installations (
      id TEXT PRIMARY KEY NOT NULL, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
      site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT, position TEXT,
      state TEXT NOT NULL CHECK(state IN ('planned','installed','cancelled','removed')),
      reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX one_planned_installation ON device_installations(device_id) WHERE state = 'planned';
    CREATE UNIQUE INDEX one_current_installation ON device_installations(device_id) WHERE state = 'installed';

    -- The 32S port layout: a profile on a manual switch, its 33 ports each mapped to a slot, fixed once recorded.
    CREATE TABLE device_hardware_profiles (
      device_id TEXT PRIMARY KEY NOT NULL REFERENCES devices(id) ${restrict},
      profile_id TEXT NOT NULL CHECK(profile_id='${hardwareProfileId}'),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(device_id,profile_id)
    );
    CREATE TABLE device_hardware_slots (
      device_id TEXT NOT NULL REFERENCES device_hardware_profiles(device_id) ${restrict},
      slot_key TEXT NOT NULL CHECK(slot_key IN (${slotKeys})),
      device_port_id TEXT NOT NULL UNIQUE REFERENCES device_ports(id) ${restrict},
      PRIMARY KEY(device_id,slot_key)
    );
    CREATE TRIGGER hardware_profile_insert BEFORE INSERT ON device_hardware_profiles
      WHEN NOT EXISTS(SELECT 1 FROM devices WHERE id=NEW.device_id AND kind='switch' AND profile='manual-physical@1')
      BEGIN SELECT RAISE(ABORT,'A port layout belongs to a switch described port by port'); END;
    CREATE TRIGGER hardware_slot_insert BEFORE INSERT ON device_hardware_slots
      WHEN NOT EXISTS(SELECT 1 FROM device_ports WHERE id=NEW.device_port_id AND device_id=NEW.device_id)
      BEGIN SELECT RAISE(ABORT,'A slot maps a port of its own device'); END;
    CREATE TRIGGER hardware_port_cap BEFORE INSERT ON device_ports
      WHEN EXISTS(SELECT 1 FROM device_hardware_profiles WHERE device_id=NEW.device_id)
      BEGIN SELECT RAISE(ABORT,'A device with a port layout has exactly its ports'); END;
    CREATE TRIGGER device_hardware_profiles_fixed BEFORE UPDATE ON device_hardware_profiles BEGIN SELECT RAISE(ABORT,'A port layout is fixed once recorded'); END;
    CREATE TRIGGER device_hardware_profiles_kept BEFORE DELETE ON device_hardware_profiles BEGIN SELECT RAISE(ABORT,'A port layout is fixed once recorded'); END;
    CREATE TRIGGER device_hardware_slots_fixed BEFORE UPDATE ON device_hardware_slots BEGIN SELECT RAISE(ABORT,'A port layout is fixed once recorded'); END;
    CREATE TRIGGER device_hardware_slots_kept BEFORE DELETE ON device_hardware_slots BEGIN SELECT RAISE(ABORT,'A port layout is fixed once recorded'); END;

    -- Connections (local patches): a cable between two ports at a site, optionally carrying our side of a fiber.
    -- An installed patch claims its ports. "In progress" and "decommissioned" are statuses on top of the state.
    CREATE TABLE local_patches (
      id TEXT PRIMARY KEY NOT NULL, site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      endpoint_id TEXT REFERENCES endpoints(id) ON DELETE RESTRICT,
      state TEXT NOT NULL CHECK(state IN ('planned','installed','cancelled','removed')),
      in_progress INTEGER NOT NULL DEFAULT 0 CHECK (in_progress IN (0, 1)),
      decommissioned INTEGER NOT NULL DEFAULT 0 CHECK (decommissioned IN (0, 1) AND (decommissioned = 0 OR state IN ('cancelled','removed'))),
      reason TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE local_patch_ends (
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT,
      side TEXT NOT NULL CHECK(side IN ('A','B')),
      panel_port_id TEXT REFERENCES ports(id) ON DELETE RESTRICT,
      device_port_id TEXT REFERENCES device_ports(id) ON DELETE RESTRICT,
      PRIMARY KEY(patch_id,side), CHECK((panel_port_id IS NULL) != (device_port_id IS NULL)),
      UNIQUE(patch_id,panel_port_id), UNIQUE(patch_id,device_port_id)
    );
    CREATE TABLE installed_panel_patch_claims (
      port_id TEXT PRIMARY KEY NOT NULL REFERENCES ports(id) ON DELETE RESTRICT,
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT
    );
    CREATE TABLE installed_device_patch_claims (
      port_id TEXT PRIMARY KEY NOT NULL REFERENCES device_ports(id) ON DELETE RESTRICT,
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT
    );
    CREATE TABLE connection_details (
      patch_id TEXT PRIMARY KEY NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT,
      description TEXT, connector_type TEXT, cable_type TEXT, media_type TEXT,
      latency_nominal_ms TEXT, latency_tolerance_ms TEXT,
      remote_address TEXT, circuit_name TEXT, provider TEXT, provider_circuit_id TEXT, access_control TEXT
    );
    CREATE TABLE connection_dns_servers (
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT,
      ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
      ip TEXT NOT NULL, hostname TEXT,
      PRIMARY KEY(patch_id, ordinal)
    );
    CREATE TABLE connection_extra_prefixes (
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT,
      ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
      prefix TEXT NOT NULL, next_hop TEXT, description TEXT, vlan INTEGER CHECK(vlan IS NULL OR vlan BETWEEN 1 AND 4094),
      PRIMARY KEY(patch_id, ordinal)
    );

    -- Counted cable stock: one pool per model, a quantity per location, and numbered movements.
    CREATE TABLE bulk_stock (
      id TEXT PRIMARY KEY NOT NULL,
      part_model_id TEXT NOT NULL UNIQUE REFERENCES part_models(id) ON DELETE RESTRICT,
      unit TEXT NOT NULL CHECK(unit = 'each'),
      revision INTEGER NOT NULL ${counter('revision')}
    );
    CREATE TABLE bulk_stock_balances (
      stock_id TEXT NOT NULL REFERENCES bulk_stock(id) ON DELETE RESTRICT,
      location_id TEXT NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL ${counter('quantity', 0)},
      PRIMARY KEY(stock_id, location_id)
    );
    CREATE TABLE bulk_stock_movements (
      id TEXT PRIMARY KEY NOT NULL,
      stock_id TEXT NOT NULL REFERENCES bulk_stock(id) ON DELETE RESTRICT,
      stock_revision INTEGER NOT NULL ${counter('stock_revision')},
      action TEXT NOT NULL CHECK(action IN ('register','add','move')),
      from_location_id TEXT REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      to_location_id TEXT NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL ${counter('quantity')},
      reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
      source_reference TEXT CHECK(source_reference IS NULL OR length(trim(source_reference)) BETWEEN 1 AND 1000),
      change_id TEXT NOT NULL REFERENCES change_log(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
      created_at TEXT NOT NULL,
      UNIQUE(stock_id, stock_revision),
      CHECK((action IN ('register','add') AND from_location_id IS NULL)
        OR (action = 'move' AND from_location_id IS NOT NULL AND from_location_id != to_location_id)),
      CHECK((action = 'register' AND stock_revision = 1) OR (action != 'register' AND stock_revision > 1))
    );

    -- Inventory assigned to a connection: an item, or cable pieces at a location. In use until released.
    CREATE TABLE allocations (
      id TEXT PRIMARY KEY NOT NULL,
      patch_id TEXT NOT NULL REFERENCES local_patches(id) ON DELETE RESTRICT,
      asset_id TEXT REFERENCES assets(id) ON DELETE RESTRICT,
      stock_id TEXT REFERENCES bulk_stock(id) ON DELETE RESTRICT,
      location_id TEXT NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL ${counter('quantity')},
      state TEXT NOT NULL CHECK(state IN ('inUse','released')),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      CHECK((asset_id IS NULL) != (stock_id IS NULL)),
      CHECK(asset_id IS NULL OR quantity=1),
      FOREIGN KEY(stock_id,location_id) REFERENCES bulk_stock_balances(stock_id,location_id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX active_asset_allocation ON allocations(asset_id) WHERE asset_id IS NOT NULL AND state = 'inUse';
    CREATE INDEX allocation_patch ON allocations(patch_id);
    CREATE INDEX allocation_stock ON allocations(stock_id,location_id,state);

    -- Network setups of a device: interfaces and addresses, routes and management paths. Every child keeps its ID
    -- for good; a retired ID can't come back.
    CREATE TABLE network_contexts (
      id TEXT PRIMARY KEY NOT NULL ${text('id', 200)},
      device_id TEXT NOT NULL REFERENCES devices(id) ${restrict},
      name TEXT NOT NULL ${text('name', 200)},
      revision INTEGER NOT NULL ${counter('revision')},
      route_scope_kind TEXT NOT NULL CHECK(route_scope_kind IN ('unknown','default','vrf')),
      vrf_name TEXT ${text('vrf_name', 200)},
      notes TEXT ${text('notes', 1000, 0)},
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      CHECK((route_scope_kind='vrf' AND vrf_name IS NOT NULL) OR (route_scope_kind IN ('unknown','default') AND vrf_name IS NULL))
    );
    CREATE TABLE network_child_identities (
      id TEXT PRIMARY KEY NOT NULL CHECK(substr(id,1,10)='net-child:' AND length(id)=46 AND instr(id,char(0))=0),
      context_id TEXT NOT NULL REFERENCES network_contexts(id) ${restrict},
      kind TEXT NOT NULL CHECK(kind IN ('interface','route','managementPath')),
      created_revision INTEGER NOT NULL ${counter('created_revision')},
      retired_revision INTEGER CHECK(retired_revision IS NULL OR (typeof(retired_revision)='integer' AND retired_revision BETWEEN 1 AND 9007199254740991 AND retired_revision>created_revision)),
      UNIQUE(id,context_id,kind), UNIQUE(id,context_id)
    );
    CREATE TABLE network_interfaces (
      id TEXT PRIMARY KEY NOT NULL,
      context_id TEXT NOT NULL REFERENCES network_contexts(id) ${restrict},
      label TEXT NOT NULL ${text('label', 200)},
      kind TEXT NOT NULL CHECK(kind IN ('physical','logical','unresolved')),
      device_port_id TEXT REFERENCES device_ports(id) ${restrict},
      UNIQUE(id,context_id),
      FOREIGN KEY(id,context_id) REFERENCES network_child_identities(id,context_id) ${restrict},
      CHECK((kind='physical' AND device_port_id IS NOT NULL) OR (kind IN ('logical','unresolved') AND device_port_id IS NULL))
    );
    CREATE TABLE network_addresses (
      context_id TEXT NOT NULL, interface_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL CHECK(typeof(ordinal)='integer' AND ordinal BETWEEN 0 AND 255),
      family TEXT NOT NULL CHECK(family IN ('ipv4','ipv6')),
      cidr TEXT NOT NULL ${text('cidr', 68)},
      PRIMARY KEY(interface_id,ordinal),
      FOREIGN KEY(interface_id,context_id) REFERENCES network_interfaces(id,context_id) ${restrict}
    );
    CREATE TABLE network_routes (
      id TEXT PRIMARY KEY NOT NULL,
      context_id TEXT NOT NULL REFERENCES network_contexts(id) ${restrict},
      family TEXT NOT NULL CHECK(family IN ('ipv4','ipv6')),
      destination TEXT ${text('destination', 68)},
      next_hop TEXT ${text('next_hop', 64)},
      egress_interface_id TEXT,
      FOREIGN KEY(id,context_id) REFERENCES network_child_identities(id,context_id) ${restrict},
      FOREIGN KEY(egress_interface_id,context_id) REFERENCES network_interfaces(id,context_id) ${restrict}
    );
    CREATE TABLE management_paths (
      id TEXT PRIMARY KEY NOT NULL,
      context_id TEXT NOT NULL REFERENCES network_contexts(id) ${restrict},
      name TEXT NOT NULL ${text('name', 200)},
      intent TEXT NOT NULL CHECK(intent IN ('oob','inband','unknown')),
      circuit_id TEXT REFERENCES circuits(id) ${restrict},
      UNIQUE(id,context_id),
      FOREIGN KEY(id,context_id) REFERENCES network_child_identities(id,context_id) ${restrict}
    );
    CREATE TABLE management_path_interfaces (
      path_id TEXT NOT NULL, context_id TEXT NOT NULL, interface_id TEXT NOT NULL,
      PRIMARY KEY(path_id,interface_id),
      FOREIGN KEY(path_id,context_id) REFERENCES management_paths(id,context_id) ${restrict},
      FOREIGN KEY(interface_id,context_id) REFERENCES network_interfaces(id,context_id) ${restrict}
    );
    CREATE INDEX network_contexts_device_id_index ON network_contexts(device_id);
    CREATE INDEX network_child_identities_context_id_index ON network_child_identities(context_id);
    CREATE INDEX network_interfaces_context_id_index ON network_interfaces(context_id);
    CREATE INDEX network_interfaces_device_port_id_index ON network_interfaces(device_port_id);
    CREATE INDEX network_routes_context_id_index ON network_routes(context_id);
    CREATE INDEX management_paths_context_id_index ON management_paths(context_id);
    CREATE INDEX management_paths_circuit_id_index ON management_paths(circuit_id);
    CREATE INDEX network_addresses_context_id_index ON network_addresses(context_id);
    CREATE TRIGGER network_context_identity BEFORE UPDATE ON network_contexts WHEN NEW.id IS NOT OLD.id OR NEW.device_id IS NOT OLD.device_id
      BEGIN SELECT RAISE(ABORT,'A network setup stays with its device'); END;
    CREATE TRIGGER network_registry_delete BEFORE DELETE ON network_child_identities BEGIN SELECT RAISE(ABORT,'Network child IDs are kept for good'); END;
    CREATE TRIGGER network_registry_insert BEFORE INSERT ON network_child_identities
      WHEN NEW.retired_revision IS NOT NULL OR NEW.created_revision IS NOT (SELECT revision FROM network_contexts WHERE id=NEW.context_id)
      BEGIN SELECT RAISE(ABORT,'A network child ID is created live, at its setup''s revision'); END;
    CREATE TRIGGER network_registry_update BEFORE UPDATE ON network_child_identities
      WHEN NEW.id IS NOT OLD.id OR NEW.context_id IS NOT OLD.context_id OR NEW.kind IS NOT OLD.kind OR NEW.created_revision IS NOT OLD.created_revision
        OR OLD.retired_revision IS NOT NULL OR NEW.retired_revision IS NULL OR NEW.retired_revision<=(OLD.created_revision)
        OR NEW.retired_revision>(SELECT revision FROM network_contexts WHERE id=OLD.context_id)
        OR EXISTS(SELECT 1 FROM network_interfaces WHERE id=OLD.id) OR EXISTS(SELECT 1 FROM network_routes WHERE id=OLD.id) OR EXISTS(SELECT 1 FROM management_paths WHERE id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'A network child ID is only retired once, after its row is gone'); END;
${(['interface:network_interfaces', 'route:network_routes', 'managementPath:management_paths']).map(pair => {
  const [kind, table] = pair.split(':');
  const live = `NOT EXISTS(SELECT 1 FROM network_child_identities WHERE id=NEW.id AND context_id=NEW.context_id AND kind='${kind}' AND retired_revision IS NULL)`;
  return `    CREATE TRIGGER ${table}_insert_identity BEFORE INSERT ON ${table} WHEN ${live} BEGIN SELECT RAISE(ABORT,'A network child needs its live ID'); END;
    CREATE TRIGGER ${table}_update_identity BEFORE UPDATE ON ${table} WHEN NEW.id IS NOT OLD.id OR NEW.context_id IS NOT OLD.context_id OR ${live} BEGIN SELECT RAISE(ABORT,'A network child needs its live ID'); END;`;
}).join('\n')}
    CREATE TRIGGER network_interface_insert_port BEFORE INSERT ON network_interfaces
      WHEN NEW.device_port_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM network_contexts c JOIN device_ports p ON p.device_id=c.device_id WHERE c.id=NEW.context_id AND p.id=NEW.device_port_id)
      BEGIN SELECT RAISE(ABORT,'An interface uses a port of its own device'); END;
    CREATE TRIGGER network_interface_update_port BEFORE UPDATE ON network_interfaces
      WHEN NEW.device_port_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM network_contexts c JOIN device_ports p ON p.device_id=c.device_id WHERE c.id=NEW.context_id AND p.id=NEW.device_port_id)
      BEGIN SELECT RAISE(ABORT,'An interface uses a port of its own device'); END;

    -- Organization and device settings, login accounts (with per-device exceptions), allowlists, SNMP and syslog.
    CREATE TABLE organization (
      id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1),
      legal_name TEXT, short_name TEXT, business_address TEXT,
      primary_contact_name TEXT, primary_contact_title TEXT, primary_contact_phone TEXT, primary_contact_email TEXT,
      signatory_name TEXT, signatory_title TEXT, signatory_phone TEXT, signatory_email TEXT
    );
    CREATE TABLE device_settings (
      id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1),
      authentication_method TEXT,
      allowlist_included INTEGER NOT NULL DEFAULT 0 CHECK(allowlist_included IN (0, 1)),
      snmp_included INTEGER NOT NULL DEFAULT 0 CHECK(snmp_included IN (0, 1)),
      snmp_view_name TEXT, snmp_group_name TEXT,
      syslog_included INTEGER NOT NULL DEFAULT 0 CHECK(syslog_included IN (0, 1)),
      syslog_format TEXT
    );
    CREATE TABLE device_accounts (
      id TEXT PRIMARY KEY NOT NULL,
      ordinal INTEGER NOT NULL UNIQUE CHECK(ordinal >= 0),
      username TEXT NOT NULL UNIQUE CHECK(length(trim(username)) > 0),
      role TEXT, privilege_level INTEGER CHECK(privilege_level IS NULL OR privilege_level BETWEEN 0 AND 15),
      description TEXT
    );
    CREATE TABLE device_account_exceptions (
      id TEXT PRIMARY KEY NOT NULL,
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
      kind TEXT NOT NULL CHECK(kind IN ('override', 'device-only', 'exclude')),
      ordinal INTEGER CHECK(ordinal IS NULL OR ordinal >= 0),
      account_id TEXT REFERENCES device_accounts(id) ON DELETE RESTRICT,
      username TEXT CHECK(username IS NULL OR length(trim(username)) > 0),
      role TEXT, privilege_level INTEGER CHECK(privilege_level IS NULL OR privilege_level BETWEEN 0 AND 15),
      description TEXT,
      CHECK((kind = 'device-only' AND account_id IS NULL AND username IS NOT NULL AND ordinal IS NOT NULL) OR
        (kind IN ('override', 'exclude') AND account_id IS NOT NULL AND username IS NULL AND ordinal IS NULL)),
      CHECK(kind != 'exclude' OR (role IS NULL AND privilege_level IS NULL AND description IS NULL))
    );
    CREATE UNIQUE INDEX one_exception_per_device_account ON device_account_exceptions(device_id, account_id) WHERE account_id IS NOT NULL;
    CREATE UNIQUE INDEX one_device_only_username ON device_account_exceptions(device_id, username) WHERE username IS NOT NULL;
    CREATE TABLE allowlist_entries (
      ordinal INTEGER PRIMARY KEY NOT NULL CHECK(ordinal >= 0),
      ip TEXT NOT NULL UNIQUE, description TEXT
    );
    CREATE TABLE snmp_users (
      ordinal INTEGER PRIMARY KEY NOT NULL CHECK(ordinal >= 0),
      id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE CHECK(length(trim(username)) > 0),
      description TEXT
    );
    CREATE TABLE snmp_allowlist_entries (
      ordinal INTEGER PRIMARY KEY NOT NULL CHECK(ordinal >= 0),
      ip TEXT NOT NULL UNIQUE, description TEXT
    );
    CREATE TABLE syslog_hosts (
      ordinal INTEGER PRIMARY KEY NOT NULL CHECK(ordinal >= 0),
      hostname TEXT NOT NULL CHECK(length(trim(hostname)) > 0),
      port INTEGER CHECK(port IS NULL OR port BETWEEN 1 AND 65535),
      protocol TEXT CHECK(protocol IS NULL OR protocol IN ('udp', 'tcp')),
      description TEXT
    );

    -- Encrypted secrets by name (read only through the secret resolver).
    CREATE TABLE secrets (
      name TEXT PRIMARY KEY NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
      ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, key_fingerprint TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}
