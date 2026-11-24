import { isIP } from "node:net";
import type {
  Connection,
  SecretRef,
  SiteOutputView,
} from "../../../shared/outputView";

import { secretMarker } from "./fillSecrets";
import { isAllowlistEntry } from "../../../shared/deviceSettings";

import { PROFILE_32S } from "../canonical/part-models";
const MISSING = "BACKPLANE_MISSING";

/** What an issue's field is, in the words of the screens that set it. */
const FIELD_LABELS: Record<string, string> = {
  generatedAt: "The generation time",
  "device.hostname": "The switch's hostname",
  "device.unsupportedTransceiver.vendorName": "The transceiver vendor name",
  "device.unsupportedTransceiver.unlockCode": "The transceiver unlock code",
  "settings.accounts.username": "An account's username",
  "settings.accounts.privilegeLevel": "An account's privilege level",
  "settings.accounts.role": "An account's role",
  "settings.allowlist.ip": "An allowlist address",
  "settings.syslog.hosts.port": "A syslog host's port",
  "settings.syslog.hosts.protocol": "A syslog host's protocol",
  "settings.snmp.viewName": "The SNMP view name",
  "settings.snmp.groupName": "The SNMP group name",
  "management.routerIp": "The management IP",
  "management.oob.interface": "The out-of-band interface",
  "management.oob.address": "The out-of-band address",
  "management.oob.gateway": "The out-of-band gateway",
  "connections.dia.ip.address": "The DIA's IP address",
  "connections.dia.ip.gateway": "The DIA's gateway",
  "connections.dia.switchInterface": "The DIA's switch interface",
  "connections.switchInterface": "A connection's switch interface",
  "connections.description": "A connection's description",
};
export function fieldLabel(field: string): string {
  const account = /^settings\.accounts\.(.+)\.password$/.exec(field);
  if (account) return `The password of account ${account[1]}`;
  const snmp = /^settings\.snmp\.(.+)\.(auth|priv)$/.exec(field);
  if (snmp) return `The SNMP ${snmp[2] === "auth" ? "authentication" : "privacy"} password of user ${snmp[1]}`;
  return FIELD_LABELS[field] ?? field;
}

export type ProductionConfigIssueCategory =
  | "missing-secret"
  | "secret-placeholder"
  | "missing-value";

export interface ProductionConfigIssue {
  category: ProductionConfigIssueCategory;
  field: string;
  message: string;
}

export interface ProductionConfigResult {
  format: "txt";
  fileName: string;
  /** Placeholder-bearing or otherwise incomplete output is never deployable as-is. */
  state: "complete" | "incomplete";
  content: string;
  issues: ProductionConfigIssue[];
}

export interface ProductionConfigOptions {
  generatedAt: string;
  /** Checks presence only. Secret values must never be passed to this renderer. */
  secretAvailable?: (ref: SecretRef) => boolean;
}

const STATIC_TCAM = `! ---------- DZ Protocol Configuration ----------
! Multi-agent routing model for advanced protocol support
service routing protocols model multi-agent

! ---------- Hardware TCAM Profile for DZ Protocol ----------
! This profile enables tunnel interface ACLs and advanced traffic management
hardware tcam
   profile tunnel-interface-acl
      feature acl port ip
         sequence 45
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops l4-src-port src-ip tcp-control ttl
         action count drop mirror
         packet ipv4 forwarding bridged
         packet ipv4 forwarding routed
         packet ipv4 forwarding routed multicast
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet ipv4 non-vxlan forwarding routed decap
         packet ipv4 vxlan eth ipv4 forwarding routed decap
         packet ipv4 vxlan forwarding bridged decap
      !
      feature acl port ip egress mpls-tunnelled-match
         sequence 95
      !
      feature acl port ipv6
         sequence 25
         key field dst-ipv6 ipv6-next-header ipv6-traffic-class l4-dst-port l4-ops-3b l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count drop mirror
         packet ipv6 forwarding bridged
         packet ipv6 forwarding routed
         packet ipv6 forwarding routed multicast
         packet ipv6 ipv6 forwarding routed decap
      !
      feature acl port ipv6 egress
         sequence 105
         key field dst-ipv6 ipv6-next-header ipv6-traffic-class l4-dst-port l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count drop mirror
         packet ipv6 forwarding bridged
         packet ipv6 forwarding routed
      !
      feature acl port mac
         sequence 55
         key size limit 160
         key field dst-mac ether-type src-mac
         action count drop mirror
         packet ipv4 forwarding bridged
         packet ipv4 forwarding routed
         packet ipv4 forwarding routed multicast
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet ipv4 non-vxlan forwarding routed decap
         packet ipv4 vxlan forwarding bridged decap
         packet ipv6 forwarding bridged
         packet ipv6 forwarding routed
         packet ipv6 forwarding routed decap
         packet ipv6 forwarding routed multicast
         packet ipv6 ipv6 forwarding routed decap
         packet mpls forwarding bridged decap
         packet mpls ipv4 forwarding mpls
         packet mpls ipv6 forwarding mpls
         packet mpls non-ip forwarding mpls
         packet non-ip forwarding bridged
      !
      feature acl subintf ip
         sequence 40
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops-18b l4-src-port src-ip tcp-control ttl
         action count drop
         packet ipv4 forwarding routed
      !
      feature acl subintf ipv6
         sequence 15
         key field dst-ipv6 ipv6-next-header l4-dst-port l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count drop
         packet ipv6 forwarding routed
      !
      feature acl tunnel interface ip
         key size limit 160
         key field inner-dst-ip inner-ip-frag inner-ip-protocol inner-l4-dst-port inner-l4-src-port inner-src-ip inner-tcp-control inner-tos inner-ttl l4-ops-7b
         action count drop
         packet ipv4 non-vxlan forwarding routed decap
      !
      feature acl vlan ip
         sequence 35
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops-18b l4-src-port src-ip tcp-control ttl
         action count drop
         packet ipv4 forwarding routed
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet ipv4 non-vxlan forwarding routed decap
         packet ipv4 vxlan eth ipv4 forwarding routed decap
      !
      feature acl vlan ipv6
         sequence 10
         key field dst-ipv6 ipv6-next-header l4-dst-port l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count drop
         packet ipv6 forwarding routed
         packet ipv6 ipv6 forwarding routed decap
      !
      feature acl vlan ipv6 egress
         sequence 20
         key field dst-ipv6 ipv6-next-header ipv6-traffic-class l4-dst-port l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count drop mirror
         packet ipv6 forwarding bridged
         packet ipv6 forwarding routed
      !
      feature counter lfib
         sequence 85
      !
      feature forwarding-destination mpls
         sequence 100
      !
      feature mirror ip
         sequence 80
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops l4-src-port src-ip tcp-control
         action count mirror set-policer
         packet ipv4 forwarding bridged
         packet ipv4 forwarding routed
         packet ipv4 forwarding routed multicast
         packet ipv4 non-vxlan forwarding routed decap
      !
      feature mpls
         sequence 5
         key size limit 160
         action drop redirect set-ecn
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet mpls ipv4 forwarding mpls
         packet mpls ipv6 forwarding mpls
         packet mpls non-ip forwarding mpls
      !
      feature mpls pop ingress
         sequence 90
      !
      feature pbr ip
         sequence 60
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops-18b l4-src-port src-ip tcp-control
         action count redirect
         packet ipv4 forwarding routed
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet ipv4 non-vxlan forwarding routed decap
         packet ipv4 vxlan forwarding bridged decap
      !
      feature pbr ipv6
         sequence 30
         key field dst-ipv6 ipv6-next-header l4-dst-port l4-src-port src-ipv6-high src-ipv6-low tcp-control
         action count redirect
         packet ipv6 forwarding routed
      !
      feature pbr mpls
         sequence 65
         key size limit 160
         key field mpls-inner-ip-tos
         action count drop redirect
         packet mpls ipv4 forwarding mpls
         packet mpls ipv6 forwarding mpls
         packet mpls non-ip forwarding mpls
      !
      feature qos ip
         sequence 75
         key size limit 160
         key field dscp dst-ip ip-frag ip-protocol l4-dst-port l4-ops l4-src-port src-ip tcp-control
         action set-dscp set-policer set-tc
         packet ipv4 forwarding routed
         packet ipv4 forwarding routed multicast
         packet ipv4 mpls ipv4 forwarding mpls decap
         packet ipv4 mpls ipv6 forwarding mpls decap
         packet ipv4 non-vxlan forwarding routed decap
      !
      feature qos ipv6
         sequence 70
         key field dst-ipv6 ipv6-next-header ipv6-traffic-class l4-dst-port l4-src-port src-ipv6-high src-ipv6-low
         action set-dscp set-policer set-tc
         packet ipv6 forwarding routed
      !
      feature tunnel vxlan
         sequence 50
         key size limit 160
         packet ipv4 vxlan eth ipv4 forwarding routed decap
         packet ipv4 vxlan forwarding bridged decap
   system profile tunnel-interface-acl
! ---------- End Configuration ----------`;

function host(address: string | null): string | null {
  return address?.split("/")[0] || null;
}

function ipv4Subnet(cidr: string): string | null {
  const [address, prefixText] = cidr.split("/");
  const prefix = Number(prefixText);
  if (!address || ![28, 29, 30].includes(prefix)) return null;
  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)
  )
    return null;
  const size = 2 ** (32 - prefix);
  octets[3] = Math.floor(octets[3]! / size) * size;
  return `${octets.join(".")}/${prefix}`;
}

function safeComment(value: string | null): string {
  return value?.replace(/[\r\n]+/g, " ").trim() || "";
}

function standardAclDenySequence(permitCount: number): number {
  return Math.max(100, (permitCount + 1) * 10);
}

type InvalidField = { field: string; expected: string };

const EOS_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const EOS_ROLE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const EOS_INTERFACE =
  /^(?:Ethernet \d+(?:\/\d+){1,2}|Management\d+|Loopback\d+|Port-Channel\d+(?:\.\d+)?)$/;

function isIPv4(value: string): boolean {
  return isIP(value) === 4;
}

/** An allowlist entry as a standard ACL's source: a range as written, an address as /32. */
const standardSource = (entry: string): string => (entry.includes("/") ? entry : `${entry}/32`);
/** The same as an extended ACL's source: a range as written, an address as "host <address>". */
const extendedSource = (entry: string): string => (entry.includes("/") ? entry : `host ${entry}`);

function isIPv4Cidr(value: string): boolean {
  const match = /^(.*)\/(0|[1-9]|[12]\d|3[0-2])$/.exec(value);
  return !!match && isIPv4(match[1]!);
}

function isHostname(value: string): boolean {
  // Keep the derived "<hostname>-config.txt" within a 255-byte filename.
  if (value.length > 244) return false;
  if (isIPv4(value)) return true;
  if (/^[\d.]+$/.test(value)) return false;
  return value
    .split(".")
    .every(
      (label) =>
        label.length > 0 &&
        label.length <= 63 &&
        /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
    );
}

function isSingleLineText(value: string): boolean {
  return (
    value.length > 0 &&
    value === value.trim() &&
    value.length <= 255 &&
    !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)
  );
}

/** Reject invalid command data before any config content is assembled. */
function validateCommandFields(
  view: SiteOutputView,
  generatedAt: string,
): void {
  const invalid: InvalidField[] = [];
  const check = (
    value: string | null | undefined,
    field: string,
    expected: string,
    predicate: (candidate: string) => boolean,
  ): void => {
    if (value !== null && value !== undefined && !predicate(value))
      invalid.push({ field, expected });
  };
  const name = (value: string | null | undefined, field: string): void =>
    check(value, field, "an EOS name token", (candidate) =>
      EOS_NAME.test(candidate),
    );
  const ip = (value: string | null | undefined, field: string): void =>
    check(value, field, "an IPv4 address", isIPv4);
  const cidr = (value: string | null | undefined, field: string): void =>
    check(value, field, "an IPv4 CIDR", isIPv4Cidr);
  const allowed = (value: string | null | undefined, field: string): void =>
    check(value, field, "an IPv4 address or range", isAllowlistEntry);
  const iface = (value: string | null | undefined, field: string): void =>
    check(value, field, "a supported EOS interface name", (candidate) =>
      EOS_INTERFACE.test(candidate),
    );
  const text = (value: string | null | undefined, field: string): void =>
    check(value, field, "trimmed single-line text", isSingleLineText);

  check(
    view.device!.hostname,
    "device.hostname",
    "a valid hostname",
    isHostname,
  );
  check(
    generatedAt,
    "generatedAt",
    "an ISO-8601 UTC timestamp",
    (candidate) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(candidate) &&
      !Number.isNaN(Date.parse(candidate)),
  );
  if (view.device!.unsupportedTransceiver)
    name(
      view.device!.unsupportedTransceiver.vendorName,
      "device.unsupportedTransceiver.vendorName",
    );

  view.settings.accounts.forEach((account, index) => {
    name(account.username, `settings.accounts[${index}].username`);
    check(
      account.role,
      `settings.accounts[${index}].role`,
      "an EOS role token",
      (value) => EOS_ROLE.test(value),
    );
    text(account.description, `settings.accounts[${index}].description`);
    if (
      account.privilegeLevel !== null &&
      (!Number.isInteger(account.privilegeLevel) ||
        account.privilegeLevel < 0 ||
        account.privilegeLevel > 15)
    )
      invalid.push({
        field: `settings.accounts[${index}].privilegeLevel`,
        expected: "an integer from 0 through 15",
      });
  });
  (view.settings.allowlist ?? []).forEach((entry, index) =>
    allowed(entry.ip, `settings.allowlist[${index}].ip`),
  );

  if (view.management.type === "oob") {
    name(view.management.oob?.vrf, "management.oob.vrf");
    iface(view.management.oob?.interface, "management.oob.interface");
    cidr(view.management.oob?.address, "management.oob.address");
    ip(view.management.oob?.gateway, "management.oob.gateway");
  } else {
    ip(view.management.routerIp, "management.routerIp");
  }

  view.connections.forEach((connection, connectionIndex) => {
    const base = `connections[${connectionIndex}]`;
    if (connection.connectionType !== "management_oob") {
      iface(connection.switchInterface, `${base}.switchInterface`);
      text(connection.description, `${base}.description`);
      cidr(connection.ip?.address, `${base}.ip.address`);
    }
    if (connection.connectionType === "dia") {
      ip(connection.ip?.gateway, `${base}.ip.gateway`);
      (connection.ip?.dnsServers ?? []).forEach((server, index) =>
        ip(server.ip, `${base}.ip.dnsServers[${index}].ip`),
      );
      (connection.ip?.extraPrefixes ?? []).forEach((prefix, index) => {
        cidr(prefix.prefix, `${base}.ip.extraPrefixes[${index}].prefix`);
        text(
          prefix.description,
          `${base}.ip.extraPrefixes[${index}].description`,
        );
      });
    }
    if (connection.connectionType === "management_oob")
      (connection.ip?.dnsServers ?? []).forEach((server, index) =>
        ip(server.ip, `${base}.ip.dnsServers[${index}].ip`),
      );
  });

  const snmp = view.settings.snmp;
  if (snmp) {
    name(snmp.viewName, "settings.snmp.viewName");
    name(snmp.groupName, "settings.snmp.groupName");
    snmp.allowlist.forEach((value, index) =>
      allowed(value, `settings.snmp.allowlist[${index}]`),
    );
    snmp.users.forEach((user, index) => {
      name(user.username, `settings.snmp.users[${index}].username`);
      text(user.description, `settings.snmp.users[${index}].description`);
    });
  }

  const syslog = view.settings.syslog;
  if (syslog) {
    check(
      syslog.format,
      "settings.syslog.format",
      "an EOS format token",
      (value) => EOS_NAME.test(value),
    );
    syslog.hosts.forEach((logger, index) => {
      check(
        logger.hostname,
        `settings.syslog.hosts[${index}].hostname`,
        "a valid hostname or IPv4 address",
        isHostname,
      );
      check(
        logger.protocol,
        `settings.syslog.hosts[${index}].protocol`,
        "tcp or udp",
        (value) => value === "tcp" || value === "udp",
      );
      if (
        logger.port !== null &&
        (!Number.isInteger(logger.port) ||
          logger.port < 1 ||
          logger.port > 65535)
      )
        invalid.push({
          field: `settings.syslog.hosts[${index}].port`,
          expected: "an integer from 1 through 65535",
        });
    });
  }

  if (invalid.length) {
    const details = invalid
      .map(({ field, expected }) => `${field} must be ${expected}`)
      .join("; ");
    throw new Error(`Invalid production config fields: ${details}`);
  }
}

/**
 * Ports the legacy production-config.eos template without a runtime template dependency.
 * It accepts only SiteOutputView data and deliberately emits placeholders, never secret values.
 */
export function renderProductionConfig(
  view: SiteOutputView,
  options: ProductionConfigOptions,
): ProductionConfigResult {
  if (
    !view.device ||
    view.device.hardwareProfile !== PROFILE_32S ||
    view.device.manufacturer !== "Arista" ||
    view.device.model !== "7280CR3A-32S"
  ) {
    throw new Error(
      "Production config is supported only for the Arista 7280CR3A-32S hardware profile",
    );
  }
  validateCommandFields(view, options.generatedAt);
  const issues: ProductionConfigIssue[] = [];
  const lines: string[] = [];
  const add = (...values: string[]): void => {
    lines.push(...values);
  };
  const required = (
    value: string | null,
    field: string,
    marker: string,
  ): string => {
    if (value && !/[\r\n]/.test(value)) return value;
    issues.push({
      category: "missing-value",
      field,
      message: `${fieldLabel(field)} isn't recorded; add it before deploying`,
    });
    return `${MISSING}_${marker}`;
  };
  // A stored secret is filled in when the file is downloaded (fillSecrets); only a missing one is an issue.
  const placeholder = (ref: SecretRef, field: string): string => {
    if (!options.secretAvailable?.(ref)) {
      issues.push({
        category: "missing-secret",
        field,
        message: `${fieldLabel(field)} isn't set; set it before deploying`,
      });
    }
    return secretMarker(ref);
  };
  const hostname = required(
    view.device.hostname,
    "device.hostname",
    "HOSTNAME",
  );
  const dia = view.connections.find(
    (connection) => connection.connectionType === "dia",
  );
  const allowlist = view.settings.allowlist;
  const snmp = view.settings.snmp;
  const mgmtAddress = view.management.oob?.address ?? null;
  const mgmtTarget = host(mgmtAddress);
  const diaTarget = host(dia?.ip?.address ?? null);

  add(
    `! ${hostname} - Production Configuration`,
    `! Generated: ${required(options.generatedAt, "generatedAt", "GENERATED_AT")}`,
    "",
    "! ---------- Basic System Configuration ----------",
    `hostname ${hostname}`,
  );

  // As the legacy template lays it out: the unlock code straight under the hostname, then one blank line.
  if (view.device.unsupportedTransceiver) {
    add(
      "! Unsupported transceiver unlock code",
      `service unsupported-transceiver ${required(view.device.unsupportedTransceiver.vendorName, "device.unsupportedTransceiver.vendorName", "TRANSCEIVER_VENDOR")} ${placeholder(view.device.unsupportedTransceiver.unlockCode, "device.unsupportedTransceiver.unlockCode")}`,
    );
  }
  add("");

  add(
    "! ---------- AAA Configuration ----------",
    "aaa authentication login default local",
    "aaa authorization exec default local",
    "",
    "! Log successful and failed authentications (SSH/console)",
    "aaa authentication policy on-success log",
    "aaa authentication policy on-failure log",
    "",
    "! Session start/stop (covers SSH AND console EXEC)",
    "aaa accounting exec default start-stop logging",
    "",
    "! Per-command accounting (optional, noisy)",
    "aaa accounting commands all default start-stop logging",
    "",
    "! ---------- Local User Accounts ----------",
  );
  for (const account of view.settings.accounts) {
    if (account.description) add(`! ${safeComment(account.description)}`);
    add(
      `username ${required(account.username, "settings.accounts.username", "ACCOUNT_USERNAME")} privilege ${account.privilegeLevel ?? required(null, "settings.accounts.privilegeLevel", "ACCOUNT_PRIVILEGE")} role ${required(account.role, "settings.accounts.role", "ACCOUNT_ROLE")} secret sha512 ${placeholder(account.password, `settings.accounts.${account.username}.password`)}`,
    );
  }

  add("", "! ---------- Access Control Lists ----------");
  if (allowlist) {
    add(
      "! SSH-MGMT - Standard ACL for SSH sources (applied globally to SSH server)",
      "ip access-list standard SSH-MGMT",
    );
    allowlist?.forEach((entry, index) =>
      add(
        `   ${(index + 1) * 10} permit ${standardSource(required(entry.ip, "settings.allowlist.ip", "ALLOWLIST_IP"))}`,
      ),
    );
    add(`   ${standardAclDenySequence(allowlist.length)} deny any log`);
  }

  if (snmp && view.management.type === "oob") {
    add(
      "! SNMP-MGMT - Standard ACL for SNMP sources (applied to SNMP server)",
      "ip access-list standard SNMP-MGMT",
    );
    snmp.allowlist.forEach((ip, index) =>
      add(`   ${(index + 1) * 10} permit ${standardSource(ip)}`),
    );
    add(
      `   ${standardAclDenySequence(snmp.allowlist.length)} deny any log`,
    );
  }

  if (view.management.type === "oob") {
    const target = required(
      mgmtTarget,
      "management.oob.address",
      "OOB_ADDRESS",
    );
    add(
      "! OOB Management ACL - restrict access to whitelisted IPs only",
      "ip access-list extended MGMT-INBOUND",
      "   counters per-entry",
    );
    if (allowlist)
      for (const entry of allowlist ?? [])
        add(`   permit tcp ${extendedSource(entry.ip)} host ${target} eq 22`);
    for (const ip of snmp?.allowlist ?? [])
      add(`   permit udp ${extendedSource(ip)} host ${target} eq snmp`);
    add(`   permit icmp any host ${target}`);
    if (allowlist) add(`   deny tcp any host ${target} eq 22 log`);
    if (snmp) add(`   deny udp any host ${target} eq snmp log`);
    addPrivateDenyRules(add);
    add(
      "",
      "! DIA ACL - permit trusted SSH/SNMP, deny SSH to DIA subnet/extra prefixes, permit production traffic",
      "ip access-list extended DIA-INBOUND",
      "   counters per-entry",
    );
    if (dia?.ip) {
      const targetDia = required(
        diaTarget,
        "connections.dia.ip.address",
        "DIA_ADDRESS",
      );
      if (allowlist)
        for (const entry of allowlist ?? [])
          add(`   permit tcp ${extendedSource(entry.ip)} host ${targetDia} eq 22`);
      for (const ip of snmp?.allowlist ?? [])
        add(`   permit udp ${extendedSource(ip)} host ${targetDia} eq snmp`);
      add(`   permit icmp any host ${targetDia}`);
      if (allowlist) {
        add(
          `   deny tcp any ${required(dia.ip.address, "connections.dia.ip.address", "DIA_CIDR")} eq ssh log`,
        );
        for (const prefix of dia.ip.extraPrefixes)
          add(`   deny tcp any ${prefix.prefix} eq ssh log`);
      }
      if (snmp)
        add(
          `   deny udp any host ${targetDia} eq snmp log`,
          `   deny tcp any host ${targetDia} eq snmp log`,
        );
    }
    addPrivateDenyRules(add);
  } else {
    const target = required(
      view.management.routerIp,
      "management.routerIp",
      "MANAGEMENT_ADDRESS",
    );
    add(
      "! In-band management ACL on DIA interface",
      "ip access-list extended DIA-INBOUND",
      "   counters per-entry",
    );
    if (allowlist)
      for (const entry of allowlist ?? [])
        add(`   permit tcp ${extendedSource(entry.ip)} host ${target} eq 22`);
    add(`   permit icmp any host ${target}`);
    for (const ip of snmp?.allowlist ?? [])
      add(`   permit udp ${extendedSource(ip)} host ${target} eq snmp`);
    if (allowlist && dia?.ip?.address) {
      const subnet = ipv4Subnet(dia.ip.address);
      if (subnet) add(`   deny tcp any ${subnet} eq ssh log`);
      for (const prefix of dia.ip.extraPrefixes)
        add(`   deny tcp any ${prefix.prefix} eq ssh log`);
    }
    if (snmp)
      add(
        `   deny udp any host ${target} eq snmp log`,
        `   deny tcp any host ${target} eq snmp log`,
      );
    addPrivateDenyRules(add);
  }

  add("", "! ---------- IP Routing ----------", "ip routing");
  if (view.management.type === "oob")
    add(
      `ip routing vrf ${view.management.oob?.vrf ?? "MGMT"}`,
      `vrf instance ${view.management.oob?.vrf ?? "MGMT"}`,
      "   description Out-of-Band Management VRF",
    );
  add(
    "",
    "! ---------- VLAN Configuration ----------",
    "! VLANs removed - using Loopback interfaces for routed IP blocks",
    "",
    "! ---------- Interface Configuration ----------",
  );
  const configuredConnections = view.connections
    .filter((candidate) => candidate.connectionType !== "management_oob")
    .sort((a, b) =>
      naturalInterfaceOrder(a.switchInterface, b.switchInterface),
    );
  for (const connection of configuredConnections)
    renderInterface(add, connection, view, required);

  add("", "! ---------- Loopback Interfaces (Extra IP Blocks) ----------");
  let loopback = 100;
  for (const connection of view.connections.filter(
    (candidate) => candidate.connectionType === "dia",
  )) {
    for (const prefix of connection.ip?.extraPrefixes ?? []) {
      add(
        "",
        `interface Loopback${loopback++}`,
        `   description Routed block ${prefix.prefix} - ${safeComment(prefix.description)}`,
        `   ip address ${host(prefix.prefix) ?? `${MISSING}_PREFIX`}/32`,
        "   no shutdown",
      );
    }
  }
  add("", "! ---------- Loopback Interface ----------");
  if (view.management.type === "oob")
    add("! Loopback0 interface skipped - using OOB management interface");
  else
    add(
      `! Loopback0 interface skipped - using DIA IP ${required(view.management.routerIp, "management.routerIp", "MANAGEMENT_ADDRESS")} for management`,
    );

  add("", "! ---------- Management Interface (OOB) ----------");
  if (view.management.type === "oob") {
    const oob = view.management.oob;
    add(
      `interface ${required(oob?.interface ?? null, "management.oob.interface", "OOB_INTERFACE")}`,
      "   description Out-of-Band Management",
      `   vrf ${oob?.vrf ?? "MGMT"}`,
      `   ip address ${required(oob?.address ?? null, "management.oob.address", "OOB_ADDRESS")}`,
      "   no shutdown",
    );
  }

  add("", "! ---------- Routing Configuration ----------");
  if (view.management.type === "oob") {
    add("! Management VRF default route (OOB path)");
    add(
      `ip route vrf ${view.management.oob?.vrf ?? "MGMT"} 0.0.0.0/0 ${required(view.management.oob?.gateway ?? null, "management.oob.gateway", "OOB_GATEWAY")}`,
    );
    if (dia)
      add(
        "! Production default route via DIA (default VRF)",
        `ip route 0.0.0.0/0 ${required(dia.ip?.gateway ?? null, "connections.dia.ip.gateway", "DIA_GATEWAY")}`,
      );
    else add("! No DIA connection - only OOB management available");
  } else if (dia) {
    add(
      `ip route 0.0.0.0/0 ${required(dia.ip?.gateway ?? null, "connections.dia.ip.gateway", "DIA_GATEWAY")}`,
    );
  } else {
    add(
      "! No DIA connection found - static routing may need manual configuration",
    );
    issues.push({
      category: "missing-value",
      field: "connections.dia",
      message: "A DIA connection is required before deployment",
    });
  }

  add("", "! ---------- SSH Configuration ----------", "management ssh");
  if (allowlist)
    add(
      "   ! Global ACL attached to SSH server",
      "   ip access-group SSH-MGMT in",
    );
  if (view.management.type === "oob") {
    if (allowlist)
      add(
        `   ip access-group SSH-MGMT vrf ${view.management.oob?.vrf ?? "MGMT"} in`,
      );
    add(
      "   !",
      `   vrf ${view.management.oob?.vrf ?? "MGMT"}`,
      "      no shutdown",
    );
  } else add("   no shutdown");

  add("", "! ---------- DNS Configuration ----------");
  if (view.management.type === "oob") {
    add("! DNS via OOB Management VRF");
    const managementConnection = view.connections.find(
      (connection) => connection.connectionType === "management_oob",
    );
    for (const dns of managementConnection?.ip?.dnsServers ?? [])
      add(`ip name-server vrf ${view.management.oob?.vrf ?? "MGMT"} ${dns.ip}`);
    add("! DNS via DIA for default VRF (production traffic)");
    for (const dns of dia?.ip?.dnsServers ?? [])
      add(`ip name-server ${dns.ip}`);
  } else {
    for (const dns of dia?.ip?.dnsServers ?? [])
      add(`ip name-server ${dns.ip}`);
  }

  if (view.settings.syslog) {
    add(
      "",
      "! ---------- Logging Configuration ----------",
      "logging console informational",
      "logging buffered 16384 informational",
    );
    for (const logger of view.settings.syslog.hosts) {
      const vrf =
        view.management.type === "oob"
          ? `vrf ${view.management.oob?.vrf ?? "MGMT"} `
          : "";
      add(
        `logging ${vrf}host ${logger.hostname} ${logger.port ?? required(null, "settings.syslog.hosts.port", "SYSLOG_PORT")} protocol ${required(logger.protocol, "settings.syslog.hosts.protocol", "SYSLOG_PROTOCOL")}`,
      );
    }
    if (view.settings.syslog.format)
      add(`logging format ${view.settings.syslog.format}`);
    if (view.management.type === "oob")
      add(
        `logging vrf ${view.management.oob?.vrf ?? "MGMT"} source-interface ${view.management.oob?.interface ?? "Management1"}`,
      );
    else if (dia)
      add(
        `logging source-interface ${required(dia.switchInterface, "connections.dia.switchInterface", "DIA_INTERFACE")}`,
      );
  }

  if (snmp) {
    add("", "! ---------- SNMPv3 Configuration ----------");
    add("! Engine ID will be auto-generated by the device");
    if (view.management.type === "oob") {
      add(`snmp-server vrf ${view.management.oob?.vrf ?? "MGMT"}`);
      add(
        `snmp-server ipv4 access-list SNMP-MGMT vrf ${view.management.oob?.vrf ?? "MGMT"}`,
      );
      add(
        `snmp-server local-interface ${view.management.oob?.interface ?? "Management1"}`,
      );
    } else if (dia)
      add(
        `snmp-server local-interface ${required(dia.switchInterface, "connections.dia.switchInterface", "DIA_INTERFACE")}`,
      );
    const viewName = required(
      snmp.viewName,
      "settings.snmp.viewName",
      "SNMP_VIEW",
    );
    const groupName = required(
      snmp.groupName,
      "settings.snmp.groupName",
      "SNMP_GROUP",
    );
    add(
      `snmp-server view ${viewName} iso included`,
      `snmp-server group ${groupName} v3 priv read ${viewName}`,
    );
    for (const user of snmp.users) {
      add(
        `! ${safeComment(user.description) || `${user.username} SNMPv3 user`}`,
        `snmp-server user ${user.username} ${groupName} v3 auth sha ${placeholder(user.auth, `settings.snmp.${user.username}.auth`)} priv aes ${placeholder(user.priv, `settings.snmp.${user.username}.priv`)}`,
      );
    }
  }

  add("", STATIC_TCAM);
  const safeFileName = /^[A-Za-z0-9_.-]+$/.test(view.device.hostname)
    ? view.device.hostname
    : hostname.replace(/[^A-Za-z0-9_.-]/g, "_");
  return {
    format: "txt",
    fileName: `${safeFileName}-config.txt`,
    state: issues.length ? "incomplete" : "complete",
    content: lines.join("\n"),   // no final line break, as the legacy template rendered
    issues,
  };
}

function naturalInterfaceOrder(a: string | null, b: string | null): number {
  return (a ?? "").localeCompare(b ?? "", "en", {
    numeric: true,
    sensitivity: "base",
  });
}

function addPrivateDenyRules(add: (...values: string[]) => void): void {
  add(
    "   deny ip 0.0.0.0/8 any",
    "   deny ip 10.0.0.0/8 any",
    "   deny ip 100.64.0.0/10 any",
    "   deny ip 127.0.0.0/8 any",
    "   deny ip 169.254.0.0/16 any",
    "   deny ip 172.16.0.0/12 any",
    "   deny ip 192.0.0.0/24 any",
    "   deny ip 192.0.2.0/24 any",
    "   deny ip 192.168.0.0/16 any",
    "   deny ip 198.18.0.0/15 any",
    "   deny ip 198.51.100.0/24 any",
    "   deny ip 203.0.113.0/24 any",
    "   deny ip 224.0.0.0/3 any",
    "   permit ip any any",
  );
}

function renderInterface(
  add: (...values: string[]) => void,
  connection: Connection,
  view: SiteOutputView,
  required: (value: string | null, field: string, marker: string) => string,
): void {
  const circuit = view.circuits.find(
    (candidate) => candidate.circuitId === connection.circuitId,
  );
  const speed =
    circuit?.bandwidth === "10G"
      ? "10000full"
      : circuit?.bandwidth === "100G"
        ? "100000full"
        : null;
  add(
    "",
    `interface ${required(connection.switchInterface, "connections.switchInterface", "SWITCH_INTERFACE")}`,
    `   description ${required(connection.description, "connections.description", "INTERFACE_DESCRIPTION")}`,
  );
  if (speed) add(`   speed forced ${speed}`);
  add("   no switchport");
  if (connection.ip?.address) add(`   ip address ${connection.ip.address}`);
  if (connection.connectionType === "dia")
    add("   ip access-group DIA-INBOUND in");
  add("   no shutdown");
}
