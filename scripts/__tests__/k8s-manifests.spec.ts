import { describe, expect, it } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dir, '../..')
const K8S_DIR = join(REPO_ROOT, 'deploy/kubernetes')
const SECRETS_DIR = join(K8S_DIR, 'secrets')

/**
 * Kubernetes PodSecurity `baseline` allowed `capabilities.add` values.
 * Regression guard for #350 (`DAC_READ_SEARCH` rejected by cluster PodSecurity).
 */
const BASELINE_ALLOWED_CAPABILITIES = new Set([
  'AUDIT_WRITE',
  'CHOWN',
  'DAC_OVERRIDE',
  'FOWNER',
  'FSETID',
  'KILL',
  'MKNOD',
  'NET_BIND_SERVICE',
  'SETFCAP',
  'SETGID',
  'SETPCAP',
  'SETUID',
  'SYS_CHROOT',
])

/**
 * Kinds disallowed in tenant manifests for Argo CD `AppProject/tenant-lexot`
 * (see Satont/k8s-infra). Regression guard for #348 (`NetworkPolicy` rejected).
 */
const DISALLOWED_TENANT_KINDS = new Set([
  'NetworkPolicy',
  'Namespace',
  'ClusterRole',
  'ClusterRoleBinding',
  'CustomResourceDefinition',
  'PersistentVolume',
  'StorageClass',
])

const WORKLOAD_KINDS = new Set(['Pod', 'Deployment', 'Job', 'CronJob', 'StatefulSet', 'DaemonSet'])

interface K8sSecurityContext {
  privileged?: boolean
  allowPrivilegeEscalation?: boolean
  readOnlyRootFilesystem?: boolean
  runAsNonRoot?: boolean
  runAsUser?: number
  seccompProfile?: { type?: string }
  capabilities?: {
    drop?: string[]
    add?: string[]
  }
}

interface K8sResources {
  requests?: Record<string, string>
  limits?: Record<string, string>
}

interface K8sContainer {
  name?: string
  ports?: { name?: string; hostPort?: number }[]
  resources?: K8sResources
  securityContext?: K8sSecurityContext
}

interface K8sPodSpec {
  hostNetwork?: boolean
  hostPID?: boolean
  hostIPC?: boolean
  automountServiceAccountToken?: boolean
  enableServiceLinks?: boolean
  securityContext?: K8sSecurityContext
  volumes?: { name?: string; hostPath?: unknown }[]
  containers?: K8sContainer[]
  initContainers?: K8sContainer[]
}

interface K8sDocument {
  apiVersion?: string
  kind?: string
  metadata?: {
    name?: string
    namespace?: string
    annotations?: Record<string, string>
  }
  spec?: K8sPodSpec & {
    revisionHistoryLimit?: number
    routes?: {
      match?: string
      priority?: number
      services?: { namespace?: string }[]
      middlewares?: { namespace?: string }[]
    }[]
    template?: { spec?: K8sPodSpec }
    jobTemplate?: { spec?: { template?: { spec?: K8sPodSpec } } }
  }
  data?: Record<string, unknown>
  stringData?: Record<string, unknown>
  sops?: {
    mac?: unknown
    age?: unknown
  }
}

function parseYamlDocuments(content: string): K8sDocument[] {
  const parsed = Bun.YAML.parse(content)
  if (!parsed) return []
  const list = Array.isArray(parsed) ? parsed : [parsed]
  return list.filter((doc): doc is K8sDocument => Boolean(doc && typeof doc === 'object'))
}

function getPodSpec(doc: K8sDocument): K8sPodSpec | undefined {
  if (doc.kind === 'Pod') {
    return doc.spec
  }
  if (doc.kind === 'CronJob') {
    return doc.spec?.jobTemplate?.spec?.template?.spec
  }
  return doc.spec?.template?.spec
}

function validateTenantDocument(fileLabel: string, doc: K8sDocument): string[] {
  const errors: string[] = []
  const kind = doc.kind ?? 'Unknown'
  const name = doc.metadata?.name ?? '<unnamed>'
  const id = `${fileLabel} (${kind}/${name})`

  if (DISALLOWED_TENANT_KINDS.has(kind)) {
    errors.push(
      `${id}: kind "${kind}" is disallowed by Argo CD AppProject/tenant-lexot (check Satont/k8s-infra before adding cluster/policy resources).`,
    )
  }

  if (kind === 'Secret') {
    errors.push(
      `${id}: plaintext Secret manifests are forbidden; encrypt via SOPS under deploy/kubernetes/secrets/*.sops.yaml and reference in secret-generator.yaml.`,
    )
  }

  if (doc.metadata?.namespace) {
    errors.push(
      `${id}: omit metadata.namespace in resource manifests; kustomization.yaml is the single owner of namespace: lexot.`,
    )
  }

  if (kind === 'IngressRoute') {
    const routes = doc.spec?.routes ?? []
    if (routes.length === 0) {
      errors.push(
        `${id}: tenant-lexot-ingressroute-guard: IngressRoute must define at least one route.`,
      )
    }
    for (const route of routes) {
      const match = route.match ?? ''
      if (!match.split('||').every((branch) => /\bHost\s*\(/i.test(branch))) {
        errors.push(
          `${id}: tenant-lexot-ingressroute-guard: Every IngressRoute rule (and every || branch) must include an explicit Host(...) matcher (got "${match}").`,
        )
      }
      if (/\bHostRegexp\s*\(/i.test(match)) {
        errors.push(
          `${id}: tenant-lexot-ingressroute-guard: HostRegexp(...) is forbidden in IngressRoute match "${match}".`,
        )
      }
      if (/(^|[^a-z0-9-])twir\.app([^a-z0-9-]|$)/i.test(match)) {
        errors.push(
          `${id}: tenant-lexot-ingressroute-guard: twir.app domain is forbidden in IngressRoute match "${match}".`,
        )
      }
      if (route.priority !== undefined && route.priority !== 0) {
        errors.push(
          `${id}: tenant-lexot-ingressroute-guard: custom route priority (${route.priority}) is forbidden.`,
        )
      }
      for (const svc of route.services ?? []) {
        if (svc.namespace && svc.namespace !== 'lexot') {
          errors.push(
            `${id}: tenant-lexot-ingressroute-guard: cross-namespace service reference ("${svc.namespace}") is forbidden.`,
          )
        }
      }
      for (const mw of route.middlewares ?? []) {
        if (mw.namespace && mw.namespace !== 'lexot') {
          errors.push(
            `${id}: tenant-lexot-ingressroute-guard: cross-namespace middleware reference ("${mw.namespace}") is forbidden.`,
          )
        }
      }
      for (const prefixMatch of match.matchAll(/PathPrefix\(`([^`]*)`\)/g)) {
        const prefix = prefixMatch[1] ?? ''
        if (!prefix.endsWith('/')) {
          errors.push(
            `${id}: IngressRoute PathPrefix(\`${prefix}\`) must end with "/" so paths like "${prefix}keys.json" do not match outside segment boundaries.`,
          )
        }
      }
    }
  }

  if (!WORKLOAD_KINDS.has(kind)) {
    return errors
  }

  const podSpec = getPodSpec(doc)
  if (!podSpec) {
    errors.push(`${id}: missing pod template spec.`)
    return errors
  }

  if (kind === 'Deployment') {
    const historyLimit = doc.spec?.revisionHistoryLimit
    if (
      typeof historyLimit !== 'number' ||
      !Number.isInteger(historyLimit) ||
      historyLimit < 0 ||
      historyLimit > 5
    ) {
      errors.push(`${id}: set spec.revisionHistoryLimit to an integer between 0 and 5.`)
    }
  }

  if (podSpec.hostNetwork) errors.push(`${id}: hostNetwork is forbidden by PodSecurity baseline.`)
  if (podSpec.hostPID) errors.push(`${id}: hostPID is forbidden by PodSecurity baseline.`)
  if (podSpec.hostIPC) errors.push(`${id}: hostIPC is forbidden by PodSecurity baseline.`)

  for (const volume of podSpec.volumes ?? []) {
    if (volume.hostPath !== undefined) {
      errors.push(
        `${id}: volume "${volume.name ?? '<unnamed>'}" uses hostPath, which is forbidden by PodSecurity baseline.`,
      )
    }
  }

  if (podSpec.automountServiceAccountToken !== false) {
    errors.push(`${id}: set automountServiceAccountToken: false on pod spec.`)
  }
  if (podSpec.enableServiceLinks !== false) {
    errors.push(`${id}: set enableServiceLinks: false on pod spec.`)
  }
  if (podSpec.securityContext?.seccompProfile?.type !== 'RuntimeDefault') {
    errors.push(`${id}: set pod securityContext.seccompProfile.type: RuntimeDefault.`)
  }

  const initSet = new Set(podSpec.initContainers ?? [])
  const allContainers = [...(podSpec.initContainers ?? []), ...(podSpec.containers ?? [])]
  const requiredResources = ['cpu', 'memory', 'ephemeral-storage'] as const
  for (const container of allContainers) {
    const isInit = initSet.has(container)
    const cid = `${id} container "${container.name ?? '<unnamed>'}"`
    const sc = container.securityContext
    if (sc?.privileged === true) {
      errors.push(`${cid}: privileged: true is forbidden by PodSecurity baseline.`)
    }
    if (sc?.allowPrivilegeEscalation !== false) {
      errors.push(`${cid}: set securityContext.allowPrivilegeEscalation: false.`)
    }
    if (sc?.readOnlyRootFilesystem !== true) {
      errors.push(`${cid}: set securityContext.readOnlyRootFilesystem: true.`)
    }
    const isExplicitRootInit = isInit && sc?.runAsNonRoot === false && sc?.runAsUser === 0
    if (sc?.runAsNonRoot !== true && !isExplicitRootInit) {
      errors.push(
        isInit
          ? `${cid}: set securityContext.runAsNonRoot: true (or explicitly opt into root with runAsNonRoot: false and runAsUser: 0).`
          : `${cid}: set securityContext.runAsNonRoot: true on main containers.`,
      )
    }
    const dropped = sc?.capabilities?.drop ?? []
    if (!dropped.includes('ALL')) {
      errors.push(`${cid}: set securityContext.capabilities.drop: [ALL].`)
    }
    for (const cap of sc?.capabilities?.add ?? []) {
      if (!BASELINE_ALLOWED_CAPABILITIES.has(cap)) {
        errors.push(
          `${cid}: capability "${cap}" violates PodSecurity baseline (allowed: ${[...BASELINE_ALLOWED_CAPABILITIES].join(', ')}).`,
        )
      }
    }
    for (const port of container.ports ?? []) {
      if (port.hostPort !== undefined && port.hostPort !== 0) {
        errors.push(`${cid}: hostPort (${port.hostPort}) is forbidden by PodSecurity baseline.`)
      }
    }
    for (const bucket of ['requests', 'limits'] as const) {
      for (const resKey of requiredResources) {
        if (!container.resources?.[bucket]?.[resKey]) {
          errors.push(`${cid}: set resources.${bucket}.${resKey}.`)
        }
      }
    }
  }

  return errors
}

function validateSopsSecretDocument(fileLabel: string, doc: K8sDocument): string[] {
  const errors: string[] = []
  if (doc.kind !== 'Secret') {
    errors.push(`${fileLabel}: expected kind: Secret, got "${doc.kind ?? 'missing'}".`)
  }
  if (doc.metadata?.namespace) {
    errors.push(
      `${fileLabel}: omit metadata.namespace in secret manifests; kustomization.yaml sets namespace: lexot.`,
    )
  }
  if (doc.metadata?.annotations?.['kustomize.config.k8s.io/needs-hash'] !== 'true') {
    errors.push(
      `${fileLabel}: set metadata.annotations['kustomize.config.k8s.io/needs-hash']: "true" so secret updates roll out pods.`,
    )
  }
  if (doc.metadata?.annotations?.['argocd.argoproj.io/sync-wave'] !== '-2') {
    errors.push(
      `${fileLabel}: set metadata.annotations['argocd.argoproj.io/sync-wave']: "-2" so secrets exist before migrations (wave -1).`,
    )
  }
  if (!doc.sops || typeof doc.sops !== 'object') {
    errors.push(`${fileLabel}: missing sops metadata block (file may be unencrypted).`)
  } else {
    if (typeof doc.sops.mac !== 'string' || !/^ENC\[AES256_GCM,[\s\S]+\]$/.test(doc.sops.mac)) {
      errors.push(`${fileLabel}: sops.mac is missing or not SOPS-encrypted.`)
    }
    if (!Array.isArray(doc.sops.age) || doc.sops.age.length === 0) {
      errors.push(`${fileLabel}: sops.age must list at least one age recipient.`)
    }
  }

  const secretEntries = [...Object.entries(doc.data ?? {}), ...Object.entries(doc.stringData ?? {})]
  if (secretEntries.length === 0) {
    errors.push(`${fileLabel}: secret has no data or stringData entries.`)
  }
  for (const [key, value] of secretEntries) {
    if (typeof value !== 'string' || !/^ENC\[AES256_GCM,[\s\S]+\]$/.test(value)) {
      errors.push(
        `${fileLabel}: key "${key}" is not SOPS-encrypted (expected ENC[AES256_GCM,...]).`,
      )
    }
  }
  return errors
}

describe('deploy/kubernetes manifest invariants', () => {
  it('keeps kustomization.yaml in sync with all entries in deploy/kubernetes/', () => {
    const kustomization = Bun.YAML.parse(
      readFileSync(join(K8S_DIR, 'kustomization.yaml'), 'utf8'),
    ) as {
      namespace?: string
      resources?: string[]
      generators?: string[]
    }

    expect(kustomization.namespace).toBe('lexot')

    const resources = kustomization.resources ?? []
    const generators = kustomization.generators ?? []
    expect(resources.length).toBeGreaterThan(0)
    expect(generators).toContain('secret-generator.yaml')

    for (const rel of [...resources, ...generators]) {
      expect(existsSync(join(K8S_DIR, rel))).toBe(true)
    }

    const entries = readdirSync(K8S_DIR, { withFileTypes: true })
    const unexpectedDirs = entries
      .filter((entry) => entry.isDirectory() && entry.name !== 'secrets')
      .map((entry) => entry.name)
    expect(unexpectedDirs).toEqual([])

    const files = entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name)
    const nonYamlFiles = files.filter((name) => !name.endsWith('.yaml'))
    expect(nonYamlFiles).toEqual([])

    const diskManifests = files
      .filter((name) => name !== 'kustomization.yaml' && name !== 'secret-generator.yaml')
      .sort()
    expect([...resources].sort()).toEqual(diskManifests)
  })

  it('enforces Argo CD tenant-lexot allowlist and PodSecurity baseline on all manifests', () => {
    const manifestFiles = readdirSync(K8S_DIR, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith('.yaml') &&
          entry.name !== 'kustomization.yaml' &&
          entry.name !== 'secret-generator.yaml',
      )
      .map((entry) => entry.name)
      .sort()

    const errors: string[] = []
    for (const file of manifestFiles) {
      const docs = parseYamlDocuments(readFileSync(join(K8S_DIR, file), 'utf8'))
      expect(docs.length).toBeGreaterThan(0)
      for (const doc of docs) {
        errors.push(...validateTenantDocument(file, doc))
      }
    }

    expect(errors).toEqual([])
  })

  it('keeps KSOPS secrets encrypted, free of stray files, and wired by exact path', () => {
    const generator = Bun.YAML.parse(
      readFileSync(join(K8S_DIR, 'secret-generator.yaml'), 'utf8'),
    ) as {
      kind?: string
      files?: string[]
    }
    expect(generator.kind).toBe('ksops')

    const secretEntries = readdirSync(SECRETS_DIR, { withFileTypes: true })
    expect(
      secretEntries.every((entry) => entry.isFile() && entry.name.endsWith('.sops.yaml')),
    ).toBe(true)

    const onDiskPaths = secretEntries.map((entry) => join(SECRETS_DIR, entry.name)).sort()
    const declaredPaths = (generator.files ?? []).map((entry) => resolve(K8S_DIR, entry)).sort()

    for (const declaredPath of declaredPaths) {
      expect(existsSync(declaredPath)).toBe(true)
      expect(dirname(declaredPath)).toBe(SECRETS_DIR)
    }
    expect(declaredPaths).toEqual(onDiskPaths)

    const errors: string[] = []
    for (const entry of secretEntries) {
      const docs = parseYamlDocuments(readFileSync(join(SECRETS_DIR, entry.name), 'utf8'))
      expect(docs).toHaveLength(1)
      errors.push(...validateSopsSecretDocument(entry.name, docs[0]!))
    }

    expect(errors).toEqual([])
  })

  it('catches real past regressions and PodSecurity/SOPS violations', () => {
    const netpolErrors = validateTenantDocument('network-policies.yaml', {
      apiVersion: 'networking.k8s.io/v1',
      kind: 'NetworkPolicy',
      metadata: { name: 'allow-backend' },
    })
    expect(netpolErrors.some((msg) => msg.includes('tenant-lexot'))).toBe(true)

    const capErrors = validateTenantDocument('rustfs.yaml', {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'rustfs' },
      spec: {
        template: {
          spec: {
            automountServiceAccountToken: false,
            enableServiceLinks: false,
            securityContext: { seccompProfile: { type: 'RuntimeDefault' } },
            initContainers: [
              {
                name: 'init-perms',
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: true,
                  capabilities: { drop: ['ALL'], add: ['CHOWN', 'DAC_READ_SEARCH', 'FOWNER'] },
                },
              },
            ],
            containers: [
              {
                name: 'rustfs',
                securityContext: {
                  allowPrivilegeEscalation: false,
                  capabilities: { drop: ['ALL'] },
                },
              },
            ],
          },
        },
      },
    })
    expect(capErrors.some((msg) => msg.includes('DAC_READ_SEARCH'))).toBe(true)
    expect(capErrors.some((msg) => msg.includes('revisionHistoryLimit'))).toBe(true)
    expect(capErrors.some((msg) => msg.includes('readOnlyRootFilesystem'))).toBe(true)
    expect(capErrors.some((msg) => msg.includes('runAsNonRoot'))).toBe(true)
    expect(capErrors.some((msg) => msg.includes('ephemeral-storage'))).toBe(true)

    const barePodErrors = validateTenantDocument('hook-pod.yaml', {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'debug-hook' },
      spec: {
        automountServiceAccountToken: false,
        enableServiceLinks: false,
        securityContext: { seccompProfile: { type: 'RuntimeDefault' } },
        volumes: [{ name: 'host', hostPath: { path: '/etc' } }],
        containers: [
          {
            name: 'hook',
            ports: [{ hostPort: 8080 }],
            securityContext: {
              allowPrivilegeEscalation: false,
              readOnlyRootFilesystem: true,
              runAsNonRoot: true,
              capabilities: { drop: ['ALL'] },
            },
          },
        ],
      },
    })
    expect(barePodErrors.some((msg) => msg.includes('hostPath'))).toBe(true)
    expect(barePodErrors.some((msg) => msg.includes('hostPort'))).toBe(true)

    const badSecretErrors = validateSopsSecretDocument('gmd-env.sops.yaml', {
      kind: 'Secret',
      metadata: { name: 'gmd-env', namespace: 'lexot' },
      stringData: {
        JWT_SECRET: 'plain-secret-value',
        TRUNCATED: 'ENC[AES256_GCM,data:abc',
      },
    })
    expect(badSecretErrors.some((msg) => msg.includes('metadata.namespace'))).toBe(true)
    expect(badSecretErrors.some((msg) => msg.includes('needs-hash'))).toBe(true)
    expect(badSecretErrors.some((msg) => msg.includes('sync-wave'))).toBe(true)
    expect(badSecretErrors.some((msg) => msg.includes('missing sops metadata'))).toBe(true)
    expect(badSecretErrors.some((msg) => msg.includes('JWT_SECRET'))).toBe(true)
    expect(badSecretErrors.some((msg) => msg.includes('TRUNCATED'))).toBe(true)

    const ingressErrors = validateTenantDocument('ingress.yaml', {
      apiVersion: 'traefik.io/v1alpha1',
      kind: 'IngressRoute',
      metadata: { name: 'gmd-https' },
      spec: {
        routes: [
          { match: 'Host(`le-xot.dev`) && PathPrefix(`/api`)' },
          { match: 'Host(`le-xot.dev`) && PathPrefix(`/ws`)' },
          { match: 'Host(`le-xot.dev`) && (Path(`/api`) || PathPrefix(`/api/`))' },
        ],
      },
    })
    expect(ingressErrors.some((msg) => msg.includes('PathPrefix(`/api`)'))).toBe(true)
    expect(ingressErrors.some((msg) => msg.includes('PathPrefix(`/ws`)'))).toBe(true)
    expect(
      ingressErrors.some(
        (msg) =>
          msg.includes('tenant-lexot-ingressroute-guard') &&
          msg.includes('Host(`le-xot.dev`) && (Path(`/api`) || PathPrefix(`/api/`))'),
      ),
    ).toBe(true)
  })
})
