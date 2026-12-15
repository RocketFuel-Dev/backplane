import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CanonicalStore } from "../src/canonical/store";
import {
  setAllowlist,
  setSnmpAllowlist,
  updateDeviceAccount,
  updateDeviceSettings,
  updateOrganization,
} from "../src/canonical/settings-store";
import { loadSecretKey } from "../src/secrets/crypto";
import { storeWith } from "./fixtures/build";
import { sample, SAMPLE_SECRETS } from "./fixtures/sample";
import { buildSiteOutputView } from "../src/outputs/buildSiteOutputView";
import { renderProductionConfig } from "../src/outputs/renderProductionConfig";
import { change } from "./fixtures/model";

const generatedAt = "2026-09-30T12:00:00.000Z";

function accountException(
  store: CanonicalStore,
  row: {
    deviceId: string;
    kind: "override" | "device-only";
    accountId?: string;
    ordinal?: number;
    username?: string;
    role: string | null;
    privilegeLevel: number | null;
    description: string | null;
  },
): { entityId: string } {
  const entityId = `output-config-${row.kind}-${row.accountId ?? row.username}`;
  store.write({ type: "testFixture", payload: { entityId } }, ({ db }) => {
    db.prepare(
      "INSERT INTO device_account_exceptions (id, device_id, kind, ordinal, account_id, username, role, privilege_level, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      entityId,
      row.deviceId,
      row.kind,
      row.ordinal ?? null,
      row.accountId ?? null,
      row.username ?? null,
      row.role,
      row.privilegeLevel,
      row.description,
    );
  });
  return { entityId };
}

function withViews(
  run: (
    views: ReturnType<typeof buildSiteOutputView>[],
    secrets: string[],
    store: CanonicalStore,
  ) => void,
): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "output-config-"));
  const keyFile = path.join(dir, "secret.key");
  loadSecretKey(keyFile, { create: true });
  const store = storeWith(sample, path.join(dir, "test.sqlite"), keyFile);
  try {
    // By site code: sites are stored by random ID, and the tests take the first site's view.
    const sites = [...store.snapshot().sites].sort((a, b) => String(a.code).localeCompare(String(b.code)));
    const views = sites.map((site) => buildSiteOutputView(store, site.id));
    run(views, SAMPLE_SECRETS, store);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("renders full placeholder-only 32S EOS configs for every site in the sample", () => {
  withViews((views, secrets) => {
    assert.equal(views.length, 3);
    const credentialValues = secrets;

    for (const view of views) {
      const result = renderProductionConfig(view, {
        generatedAt,
        secretAvailable: () => false,
      });
      assert.equal(result.format, "txt");
      assert.equal(result.fileName, `${view.device!.hostname}-config.txt`);
      assert.equal(result.state, "incomplete");
      assert.match(
        result.content,
        new RegExp(
          `^! ${view.device!.hostname} - Production Configuration`,
          "m",
        ),
      );
      assert.match(
        result.content,
        /^! ---------- Basic System Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- AAA Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- Access Control Lists ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- Interface Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- Routing Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- SSH Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- DNS Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- Logging Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- SNMPv3 Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- DZ Protocol Configuration ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- Hardware TCAM Profile for DZ Protocol ----------$/m,
      );
      assert.match(
        result.content,
        /^! ---------- End Configuration ----------$/m,
      );
      assert.match(result.content, /BACKPLANE_SECRET_REQUIRED/);
      assert.ok(
        result.issues.some((issue) => issue.category === "missing-secret"),
      );
      for (const credential of credentialValues) {
        assert.equal(
          result.content.includes(credential),
          false,
          "credential leaked into rendered config",
        );
        assert.equal(
          JSON.stringify(result.issues).includes(credential),
          false,
          "credential leaked into issue metadata",
        );
      }
    }
  });
});

test("secret availability changes issue state but never substitutes resolved values", () => {
  withViews((views) => {
    const view = views.find(
      (candidate) => candidate.settings.accounts.length > 0,
    )!;
    const result = renderProductionConfig(view, {
      generatedAt,
      secretAvailable: () => true,
    });
    assert.equal(
      result.issues.some((issue) => issue.category === "missing-secret"),
      false,
    );
    assert.match(result.content, /BACKPLANE_SECRET_REQUIRED/);
    assert.doesNotMatch(result.content, /secret sha512 \$6\$/);
  });
});

test("canonical organization and per-device settings are authoritative with ID-keyed secret refs", () => {
  withViews((views, _data, store) => {
    const seed = views.find(
      (candidate) =>
        candidate.device &&
        candidate.connections.some(
          (connection) =>
            connection.connectionType === "dia" &&
            connection.ip?.dnsServers.length &&
            connection.ip.extraPrefixes.length,
        ),
    );
    assert.ok(seed?.device, "site with a device and complete DIA settings");
    const seedDeviceId = seed.device.deviceId;

    let snapshot = store.snapshot();
    const globalAccount = snapshot.deviceAccounts[0];
    assert.ok(globalAccount, "a global account");
    change(store, updateOrganization, {
      details: { legalName: "Canonical Networks LLC" },
    });
    change(store, updateDeviceAccount, {
      accountId: globalAccount.id,
      username: "canonical-admin",
      role: globalAccount.role,
      privilegeLevel: globalAccount.privilegeLevel,
      description: globalAccount.description,
    });
    const override = accountException(store, {
      deviceId: seedDeviceId,
      accountId: globalAccount.id,
      kind: "override",
      role: "network-admin",
      privilegeLevel: 14,
      description: "Canonical device override",
    });
    const deviceOnly = accountException(store, {
      deviceId: seedDeviceId,
      kind: "device-only",
      ordinal: 0,
      username: "site-operator",
      role: "operator",
      privilegeLevel: 7,
      description: "Canonical device-only account",
    });
    snapshot = store.snapshot();
    change(store, setAllowlist, {
      entries: [{ ip: "192.0.2.44", description: "Canonical NOC" }],
    });

    const view = buildSiteOutputView(store, seed.source.siteId);
    assert.equal(view.organization.legalName, "Canonical Networks LLC");
    assert.deepEqual(view.settings.allowlist, [
      { ip: "192.0.2.44", description: "Canonical NOC" },
    ]);
    const overridden = view.settings.accounts.find(
      (account) => account.username === "canonical-admin",
    );
    assert.deepEqual(
      overridden && {
        privilegeLevel: overridden.privilegeLevel,
        description: overridden.description,
        secretKey: overridden.password.key,
      },
      {
        privilegeLevel: 14,
        description: "Canonical device override",
        secretKey: `device-account-exception:${override.entityId}:password-hash`,
      },
    );
    assert.equal(
      view.settings.accounts.find(
        (account) => account.username === "site-operator",
      )?.password.key,
      `device-account-exception:${deviceOnly.entityId}:password-hash`,
    );
    assert.ok(view.settings.snmp, "SNMP remains enabled in the complete view");
    const snmpUser = snapshot.deviceSettings.snmpUsers[0];
    assert.ok(snmpUser, "an SNMP user");
    assert.deepEqual(
      [
        view.settings.snmp.users[0]?.auth.key,
        view.settings.snmp.users[0]?.priv.key,
      ],
      [`snmp-user:${snmpUser.id}:auth`, `snmp-user:${snmpUser.id}:priv`],
    );
    assert.ok(view.settings.syslog, "syslog remains enabled in the complete view");
    assert.ok(view.settings.accounts.length > 0);

    const other = views.find(
      (candidate) => candidate.device?.deviceId !== seedDeviceId,
    );
    assert.ok(other?.device);
    const otherView = buildSiteOutputView(store, other.source.siteId);
    assert.equal(
      otherView.settings.accounts.find(
        (account) => account.username === "canonical-admin",
      )?.password.key,
      `device-account:${globalAccount.id}:password-hash`,
    );
    assert.equal(
      otherView.settings.accounts.some(
        (account) => account.username === "site-operator",
      ),
      false,
    );
  });
});

test("OOB SSH and SNMP allowlists remain independently enforced", () => {
  withViews((views, _data, store) => {
    const seed = views.find(
      (candidate) => candidate.management.type === "oob" && candidate.device,
    );
    assert.ok(seed?.device, "OOB 32S site");

    change(store, updateDeviceSettings, {
      details: {
        allowlistIncluded: true,
        snmpIncluded: true,
      },
    });
    change(store, setAllowlist, {
      entries: [{ ip: "8.8.4.4", description: "SSH NOC" }],
    });
    change(store, setSnmpAllowlist, {
      entries: [{ ip: "9.9.9.9", description: "SNMP NMS" }],
    });

    const view = buildSiteOutputView(store, seed.source.siteId);
    const oob = view.management.oob;
    assert.ok(oob?.address);
    const oobTarget = oob.address.split("/")[0];
    const result = renderProductionConfig(view, {
      generatedAt,
      secretAvailable: () => false,
    });
    const lines = result.content.split("\n");
    const aclBody = (name: string): string[] => {
      const start = lines.indexOf(`ip access-list standard ${name}`);
      assert.notEqual(start, -1, `${name} is rendered`);
      const end = lines.findIndex((line, index) => index > start && !line.startsWith(" "));   // the stanza ends with its indented lines
      return lines.slice(start + 1, end === -1 ? undefined : end);
    };
    const sshAcl = aclBody("SSH-MGMT");
    const snmpAcl = aclBody("SNMP-MGMT");

    assert.equal(view.management.type, "oob");
    assert.deepEqual(view.settings.allowlist, [
      { ip: "8.8.4.4", description: "SSH NOC" },
    ]);
    assert.deepEqual(view.settings.snmp?.allowlist, ["9.9.9.9"]);
    assert.ok(snmpAcl.includes("   10 permit 9.9.9.9/32"));
    assert.ok(snmpAcl.includes("   100 deny any log"));
    assert.equal(sshAcl.some((line) => line.includes("9.9.9.9")), false);
    assert.ok(sshAcl.includes("   10 permit 8.8.4.4/32"));
    assert.ok(
      lines.includes(
        `snmp-server ipv4 access-list SNMP-MGMT vrf ${oob.vrf}`,
      ),
    );
    assert.ok(
      lines.includes(
        `   permit udp host 9.9.9.9 host ${oobTarget} eq snmp`,
      ),
    );
    assert.ok(
      lines.includes(`   ip access-group SSH-MGMT vrf ${oob.vrf} in`),
    );

    change(store, setSnmpAllowlist, {
      entries: [],
    });
    const emptySnmpView = buildSiteOutputView(store, seed.source.siteId);
    const emptySnmpLines = renderProductionConfig(emptySnmpView, {
      generatedAt,
      secretAvailable: () => false,
    }).content.split("\n");
    const emptySnmpAcl = emptySnmpLines.indexOf(
      "ip access-list standard SNMP-MGMT",
    );
    assert.notEqual(emptySnmpAcl, -1);
    assert.equal(emptySnmpLines[emptySnmpAcl + 1], "   100 deny any log");
    assert.ok(
      emptySnmpLines.includes(
        `snmp-server ipv4 access-list SNMP-MGMT vrf ${oob.vrf}`,
      ),
    );
    assert.ok(
      emptySnmpLines.includes(
        `   deny udp any host ${oobTarget} eq snmp log`,
      ),
    );
  });
});

test("an allowlist range is written as itself; a single address as /32 or host", () => {
  withViews((views, _data, store) => {
    const seed = views.find((candidate) => candidate.management.type === "oob" && candidate.device);
    assert.ok(seed?.device, "OOB 32S site");
    change(store, updateDeviceSettings, { details: { allowlistIncluded: true, snmpIncluded: true } });
    // A range must start at its first address (the legacy app accepted any, then wrote "…/24/32").
    assert.throws(() => change(store, setAllowlist, { entries: [{ ip: "198.51.100.7/24", description: "Office" }] }), /starts at its first address: 198\.51\.100\.0\/24/);
    change(store, setAllowlist, { entries: [{ ip: "198.51.100.0/24", description: "Office" }, { ip: "8.8.4.4", description: "NOC" }] });
    change(store, setSnmpAllowlist, { entries: [{ ip: "203.0.113.0/28", description: "NMS" }] });
    const view = buildSiteOutputView(store, seed.source.siteId);
    const target = view.management.oob!.address!.split("/")[0];
    const content = renderProductionConfig(view, { generatedAt, secretAvailable: () => false }).content;
    for (const line of ["   10 permit 198.51.100.0/24", "   20 permit 8.8.4.4/32", "   10 permit 203.0.113.0/28",
      `   permit tcp 198.51.100.0/24 host ${target} eq 22`, `   permit tcp host 8.8.4.4 host ${target} eq 22`, `   permit udp 203.0.113.0/28 host ${target} eq snmp`]) {
      assert.ok(content.split("\n").includes(line), line);
    }
    assert.doesNotMatch(content, /\/24\/32|\/28\/32/);
  });
});

test("standard management ACL sequences stay ordered beyond nine permits", () => {
  withViews((views) => {
    const seed = views.find(
      (candidate) =>
        candidate.management.type === "oob" &&
        candidate.device &&
        candidate.settings.snmp,
    );
    assert.ok(seed?.settings.snmp, "OOB 32S site with SNMP settings");

    const aclBody = (content: string, name: string): string[] => {
      const lines = content.split("\n");
      const start = lines.indexOf(`ip access-list standard ${name}`);
      assert.notEqual(start, -1, `${name} is rendered`);
      const end = lines.findIndex((line, index) => index > start && !line.startsWith(" "));   // the stanza ends with its indented lines
      return lines.slice(start + 1, end === -1 ? undefined : end);
    };

    for (const entryCount of [10, 11]) {
      const view: ReturnType<typeof buildSiteOutputView> = structuredClone(seed);
      view.settings.allowlist = Array.from({ length: entryCount }, (_, index) => ({
        ip: `198.51.100.${index + 1}`,
        description: `SSH source ${index + 1}`,
      }));
      view.settings.snmp!.allowlist = Array.from(
        { length: entryCount },
        (_, index) => `203.0.113.${index + 1}`,
      );

      const content = renderProductionConfig(view, {
        generatedAt,
        secretAvailable: () => false,
      }).content;
      const expectedDenySequence = (entryCount + 1) * 10;

      const aclCases: [string, string[]][] = [
        [
          "SSH-MGMT",
          view.settings.allowlist.map((entry) => entry.ip),
        ],
        ["SNMP-MGMT", view.settings.snmp!.allowlist],
      ];
      for (const [name, addresses] of aclCases) {
        const body = aclBody(content, name);
        assert.deepEqual(
          body,
          [
            ...addresses.map(
              (address, index) =>
                `   ${(index + 1) * 10} permit ${address}/32`,
            ),
            `   ${expectedDenySequence} deny any log`,
          ],
          `${name} with ${entryCount} entries has all permits followed by one final deny`,
        );
        assert.equal(
          new Set(body.map((line) => line.trim().split(" ")[0])).size,
          body.length,
          `${name} with ${entryCount} entries has unique sequence numbers`,
        );
      }
    }
  });
});

test("canonical section opt-outs omit only their production config sections", () => {
  withViews((views, _data, store) => {
    const sites = [
      views.find((view) => view.management.type === "inband" && view.connections.some((c) => c.connectionType === "dia")),
      views.find((view) => view.management.type === "oob"),
    ];
    assert.ok(sites[0]?.device, "in-band 32S site");
    assert.ok(sites[1]?.device, "OOB 32S site");

    const updateSections = (
      _changeId: string,
      details: {
        allowlistIncluded: boolean;
        snmpIncluded: boolean;
        syslogIncluded: boolean;
      },
    ): void => {
      change(store, updateDeviceSettings, { details });
    };
    const rebuiltResults = () =>
      sites.map((site) => {
        const view = buildSiteOutputView(store, site!.source.siteId);
        return {
          view,
          content: renderProductionConfig(view, {
            generatedAt,
            secretAvailable: () => false,
          }).content,
        };
      });

    updateSections("output-config-disable-allowlist", {
      allowlistIncluded: false,
      snmpIncluded: true,
      syslogIncluded: true,
    });
    for (const { view, content } of rebuiltResults()) {
      assert.equal(view.settings.allowlist, null);
      assert.ok(view.settings.snmp, "SNMP remains independently enabled");
      assert.ok(view.settings.syslog, "syslog remains independently enabled");
      assert.doesNotMatch(content, /SSH-MGMT/);
      assert.doesNotMatch(content, /permit tcp host .* eq (?:22|ssh)$/m);
      assert.doesNotMatch(content, /deny tcp any .* eq (?:22|ssh) log$/m);
      assert.match(content, /^ip access-list extended DIA-INBOUND$/m);
      assert.match(content, /^\s+permit udp host .* eq snmp$/m);
      assert.match(content, /^logging (?:vrf \S+ )?host /m);
      assert.match(content, /^! ---------- SNMPv3 Configuration ----------$/m);
    }

    updateSections("output-config-disable-snmp", {
      allowlistIncluded: true,
      snmpIncluded: false,
      syslogIncluded: true,
    });
    for (const { view, content } of rebuiltResults()) {
      assert.ok(view.settings.allowlist);
      assert.equal(view.settings.snmp, null);
      assert.ok(view.settings.syslog, "syslog remains independently enabled");
      assert.match(content, /^ip access-list standard SSH-MGMT$/m);
      assert.doesNotMatch(content, /^! ---------- SNMPv3 Configuration ----------$/m);
      assert.doesNotMatch(content, /^snmp-server /m);
      assert.doesNotMatch(content, / eq snmp(?: log)?$/m);
      assert.match(content, /^logging (?:vrf \S+ )?host /m);
    }

    updateSections("output-config-disable-syslog", {
      allowlistIncluded: true,
      snmpIncluded: true,
      syslogIncluded: false,
    });
    for (const { view, content } of rebuiltResults()) {
      assert.ok(view.settings.allowlist);
      assert.ok(view.settings.snmp, "SNMP remains independently enabled");
      assert.equal(view.settings.syslog, null);
      assert.match(content, /^ip access-list standard SSH-MGMT$/m);
      assert.match(content, /^! ---------- SNMPv3 Configuration ----------$/m);
      assert.doesNotMatch(content, /^! ---------- Logging Configuration ----------$/m);
      assert.doesNotMatch(content, /^logging /m);
    }
  });
});

test("rejects command injection and malformed fields before returning EOS content", () => {
  withViews((views) => {
    const complete = views.find(
      (candidate) =>
        candidate.settings.accounts.length > 0 &&
        candidate.settings.snmp &&
        candidate.settings.syslog &&
        candidate.connections.some(
          (connection) =>
            connection.connectionType === "dia" &&
            connection.ip?.dnsServers.length &&
            connection.ip.extraPrefixes.length,
        ),
    )!;
    const inband = views.find(
      (candidate) => candidate.management.type === "inband" && candidate.connections.some((c) => c.connectionType === "dia"),
    )!;
    const oob = views.find((candidate) => candidate.management.type === "oob")!;
    assert.ok(complete);
    assert.ok(inband);
    assert.ok(oob);

    type AdversarialCase = {
      name: string;
      source?: typeof complete;
      field: RegExp;
      mutate: (
        candidate: typeof complete,
        options: { generatedAt: string },
      ) => void;
    };
    const diaIndex = complete.connections.findIndex(
      (connection) => connection.connectionType === "dia",
    );
    const inbandDiaIndex = inband.connections.findIndex(
      (connection) => connection.connectionType === "dia",
    );
    const cases: AdversarialCase[] = [
      {
        name: "hostname CRLF command injection",
        field: /device\.hostname/,
        mutate: (view) => {
          view.device!.hostname = "safe\r\nhostname attacker";
        },
      },
      {
        name: "generated timestamp comment injection",
        field: /generatedAt/,
        mutate: (_view, options) => {
          options.generatedAt = `${generatedAt}\nusername attacker`;
        },
      },
      {
        name: "transceiver vendor token splitting",
        field: /unsupportedTransceiver\.vendorName/,
        mutate: (view) => {
          view.device!.unsupportedTransceiver!.vendorName = "Double Zero";
        },
      },
      {
        name: "account username token splitting",
        field: /accounts\[0\]\.username/,
        mutate: (view) => {
          view.settings.accounts[0]!.username = "noc admin";
        },
      },
      {
        name: "account role token splitting",
        field: /accounts\[0\]\.role/,
        mutate: (view) => {
          view.settings.accounts[0]!.role = "network admin";
        },
      },
      {
        name: "account description EOS injection",
        field: /accounts\[0\]\.description/,
        mutate: (view) => {
          view.settings.accounts[0]!.description =
            "operator\r\nusername attacker";
        },
      },
      {
        name: "account privilege out of range",
        field: /accounts\[0\]\.privilegeLevel/,
        mutate: (view) => {
          view.settings.accounts[0]!.privilegeLevel = 16;
        },
      },
      {
        name: "allowlist repeated-sink IP injection",
        field: /allowlist\[0\]\.ip/,
        mutate: (view) => {
          view.settings.allowlist![0]!.ip = "192.0.2.1\npermit ip any any";
        },
      },
      {
        name: "router IP rejects CIDR token",
        source: inband,
        field: /management\.routerIp/,
        mutate: (view) => {
          view.management.routerIp = "192.0.2.1/24";
        },
      },
      {
        name: "interface token manipulation",
        field: /switchInterface/,
        mutate: (view) => {
          view.connections[diaIndex]!.switchInterface = "Ethernet 1/1 shutdown";
        },
      },
      {
        name: "interface description EOS injection",
        field: /connections\[\d+\]\.description/,
        mutate: (view) => {
          view.connections[diaIndex]!.description = "DIA\nno shutdown";
        },
      },
      {
        name: "interface address malformed prefix",
        field: /ip\.address/,
        mutate: (view) => {
          view.connections[diaIndex]!.ip!.address = "192.0.2.1/33";
        },
      },
      {
        name: "gateway token manipulation",
        field: /ip\.gateway/,
        mutate: (view) => {
          view.connections[diaIndex]!.ip!.gateway = "192.0.2.1 0.0.0.0";
        },
      },
      {
        name: "DNS address CRLF injection",
        field: /dnsServers\[0\]\.ip/,
        mutate: (view) => {
          view.connections[diaIndex]!.ip!.dnsServers[0]!.ip =
            "8.8.8.8\r\nhostname attacker";
        },
      },
      {
        name: "extra prefix token injection",
        field: /extraPrefixes\[0\]\.prefix/,
        mutate: (view) => {
          view.connections[diaIndex]!.ip!.extraPrefixes[0]!.prefix =
            "203.0.113.0/28 eq ssh";
        },
      },
      {
        name: "extra prefix comment injection",
        field: /extraPrefixes\[0\]\.description/,
        mutate: (view) => {
          view.connections[diaIndex]!.ip!.extraPrefixes[0]!.description =
            "routed block\ninterface Loopback999";
        },
      },
      {
        name: "SNMP group whitespace manipulation",
        field: /snmp\.groupName/,
        mutate: (view) => {
          view.settings.snmp!.groupName = "NMS group";
        },
      },
      {
        name: "SNMP user command injection",
        field: /snmp\.users\[0\]\.username/,
        mutate: (view) => {
          view.settings.snmp!.users[0]!.username = "nmsv3\nend";
        },
      },
      {
        name: "SNMP allowlist malformed address",
        field: /snmp\.allowlist\[0\]/,
        mutate: (view) => {
          view.settings.snmp!.allowlist = ["999.2.3.4"];
        },
      },
      {
        name: "syslog hostname command injection",
        field: /syslog\.hosts\[0\]\.hostname/,
        mutate: (view) => {
          view.settings.syslog!.hosts[0]!.hostname = "logs.example\nend";
        },
      },
      {
        name: "syslog protocol token manipulation",
        field: /syslog\.hosts\[0\]\.protocol/,
        mutate: (view) => {
          view.settings.syslog!.hosts[0]!.protocol = "tcp 514";
        },
      },
      {
        name: "syslog format comment injection",
        field: /syslog\.format/,
        mutate: (view) => {
          view.settings.syslog!.format = "rfc5424\r\nhostname attacker";
        },
      },
      {
        name: "syslog port out of range",
        field: /syslog\.hosts\[0\]\.port/,
        mutate: (view) => {
          view.settings.syslog!.hosts[0]!.port = 0;
        },
      },
      {
        name: "OOB VRF token splitting",
        source: oob,
        field: /management\.oob\.vrf/,
        mutate: (view) => {
          view.management.oob!.vrf = "MGMT default";
        },
      },
      {
        name: "OOB interface command injection",
        source: oob,
        field: /management\.oob\.interface/,
        mutate: (view) => {
          view.management.oob!.interface = "Management1\nshutdown";
        },
      },
      {
        name: "OOB CIDR leading whitespace",
        source: oob,
        field: /management\.oob\.address/,
        mutate: (view) => {
          view.management.oob!.address = " 192.0.2.2/30";
        },
      },
      {
        name: "OOB gateway rejects CIDR",
        source: oob,
        field: /management\.oob\.gateway/,
        mutate: (view) => {
          view.management.oob!.gateway = "192.0.2.1/30";
        },
      },
      {
        name: "in-band DIA interface validation is not index-dependent",
        source: inband,
        field: /switchInterface/,
        mutate: (view) => {
          view.connections[inbandDiaIndex]!.switchInterface = "Ethernet 1/1\t";
        },
      },
    ];

    for (const adversarial of cases) {
      const candidate = structuredClone(adversarial.source ?? complete);
      const options = { generatedAt };
      adversarial.mutate(candidate, options);
      assert.throws(
        () => renderProductionConfig(candidate, options),
        (error: unknown) => {
          assert.ok(error instanceof Error, adversarial.name);
          assert.match(
            error.message,
            /^Invalid production config fields:/,
            adversarial.name,
          );
          assert.match(error.message, adversarial.field, adversarial.name);
          return true;
        },
      );
    }
  });
});

test("interface rendering is deterministic rather than canonical-id ordered", () => {
  withViews((views) => {
    const view = views.find(
      (candidate) =>
        candidate.connections.filter(
          (connection) => connection.connectionType !== "management_oob",
        ).length > 2,
    )!;
    const reversed = structuredClone(view);
    reversed.connections.reverse();
    const options = { generatedAt, secretAvailable: () => false };
    assert.equal(
      renderProductionConfig(reversed, options).content,
      renderProductionConfig(view, options).content,
    );
  });
});

test("fails closed outside the supported 32S profile and marks missing operational facts", () => {
  withViews((views) => {
    const view = structuredClone(views[0]!);
    view.device!.hardwareProfile = "some-other-profile";
    assert.throws(
      () => renderProductionConfig(view, { generatedAt }),
      /Arista 7280CR3A-32S/,
    );

    view.device!.hardwareProfile = "arista-7280cr3a-32s-physical@1";
    view.connections[0]!.switchInterface = null;
    const result = renderProductionConfig(view, {
      generatedAt,
      secretAvailable: () => true,
    });
    assert.equal(result.state, "incomplete");
    assert.ok(
      result.issues.some(
        (issue) =>
          issue.category === "missing-value" &&
          issue.field === "connections.switchInterface",
      ),
    );
    assert.match(result.content, /BACKPLANE_MISSING_SWITCH_INTERFACE/);
  });
});
