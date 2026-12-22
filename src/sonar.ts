export interface SonarConfig {
  host: string;
  token: string;
  organization: string;
  projectKey: string;
}

export interface SonarScope {
  branch?: string;
  pullRequest?: string;
}

export interface FetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string> }
) => Promise<FetchResponse>;

export interface Finding {
  key: string;
  rule: string;
  file: string;
  line: number;
  message: string;
}

export interface GateResult {
  status: string;
  failed: string[];
}

export interface PullRequestRef {
  key: string;
  branch: string;
  base: string;
  repository: string;
}

export interface ScanOptions {
  sources: string;
  lcov?: string;
  pullRequest?: PullRequestRef;
  exclusions?: string;
}

export function apiUrl(
  config: SonarConfig,
  path: string,
  params: Record<string, string | undefined>
): string {
  const host = config.host.endsWith('/')
    ? config.host.slice(0, -1)
    : config.host;
  const filteredParams: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      filteredParams[key] = value;
    }
  }
  const searchParams = new URLSearchParams(filteredParams);
  const query = searchParams.toString();
  return query ? `${host}${path}?${query}` : `${host}${path}`;
}

export async function getJson(
  fetchFn: FetchLike,
  config: SonarConfig,
  path: string,
  params: Record<string, string | undefined>
): Promise<unknown> {
  const url = apiUrl(config, path, params);
  const response = await fetchFn(url, {
    headers: { Authorization: 'Bearer ' + config.token },
  });
  if (!response.ok) {
    throw new Error(`SonarQube API ${path} answered ${response.status}`);
  }
  return await response.json();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseFinding(item: unknown): Finding | undefined {
  if (!isObject(item)) {
    return undefined;
  }
  const key = item['key'];
  const rule = item['rule'];
  const component = item['component'];
  const lineVal = item['line'];
  const message = item['message'];

  if (
    typeof key !== 'string' ||
    typeof rule !== 'string' ||
    typeof component !== 'string' ||
    typeof message !== 'string'
  ) {
    return undefined;
  }

  const colonIdx = component.indexOf(':');
  const file = colonIdx >= 0 ? component.slice(colonIdx + 1) : component;
  const line = typeof lineVal === 'number' ? lineVal : 0;

  return { key, rule, file, line, message };
}

export async function openFindings(
  fetchFn: FetchLike,
  config: SonarConfig,
  rules: readonly string[],
  scope: SonarScope
): Promise<Finding[]> {
  const rulesParam = rules.length > 0 ? rules.join(',') : undefined;
  const params: Record<string, string | undefined> = {
    componentKeys: config.projectKey,
    rules: rulesParam,
    resolved: 'false',
    ps: '500',
    branch: scope.branch,
    pullRequest: scope.pullRequest,
  };
  const json = await getJson(fetchFn, config, '/api/issues/search', params);
  if (!isObject(json)) {
    return [];
  }
  const issues = json['issues'];
  if (!Array.isArray(issues)) {
    return [];
  }
  const findings: Finding[] = [];
  for (const issue of issues) {
    const finding = parseFinding(issue);
    if (finding !== undefined) {
      findings.push(finding);
    }
  }
  return findings;
}

export async function gateStatus(
  fetchFn: FetchLike,
  config: SonarConfig,
  scope: SonarScope
): Promise<GateResult> {
  const params: Record<string, string | undefined> = {
    projectKey: config.projectKey,
    branch: scope.branch,
    pullRequest: scope.pullRequest,
  };
  const json = await getJson(
    fetchFn,
    config,
    '/api/qualitygates/project_status',
    params
  );
  if (!isObject(json)) {
    return { status: 'NONE', failed: [] };
  }
  const projectStatus = json['projectStatus'];
  if (!isObject(projectStatus)) {
    return { status: 'NONE', failed: [] };
  }
  const statusVal = projectStatus['status'];
  const status = typeof statusVal === 'string' ? statusVal : 'NONE';
  const conditions = projectStatus['conditions'];
  const failed: string[] = [];

  if (Array.isArray(conditions)) {
    for (const cond of conditions) {
      if (!isObject(cond)) {
        continue;
      }
      const condStatus = cond['status'];
      if (condStatus === 'ERROR') {
        const metricKey =
          typeof cond['metricKey'] === 'string' ? cond['metricKey'] : '?';
        const actualValue =
          typeof cond['actualValue'] === 'string'
            ? cond['actualValue']
            : typeof cond['actualValue'] === 'number'
            ? String(cond['actualValue'])
            : '?';
        const errorThreshold =
          typeof cond['errorThreshold'] === 'string'
            ? cond['errorThreshold']
            : typeof cond['errorThreshold'] === 'number'
            ? String(cond['errorThreshold'])
            : '?';
        failed.push(`${metricKey} ${actualValue} (threshold ${errorThreshold})`);
      }
    }
  }

  return { status, failed };
}

export function readTaskId(reportTaskText: string): string | undefined {
  const lines = reportTaskText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('ceTaskId=')) {
      return trimmed.slice('ceTaskId='.length).trim();
    }
  }
  return undefined;
}

export async function waitForTask(
  fetchFn: FetchLike,
  config: SonarConfig,
  taskId: string,
  attempts: number,
  sleep: (ms: number) => Promise<void>
): Promise<string> {
  for (let i = 0; i < attempts; i++) {
    const json = await getJson(fetchFn, config, '/api/ce/task', { id: taskId });
    if (isObject(json)) {
      const task = json['task'];
      if (isObject(task)) {
        const taskStatus = task['status'];
        if (
          taskStatus === 'SUCCESS' ||
          taskStatus === 'FAILED' ||
          taskStatus === 'CANCELED'
        ) {
          return taskStatus;
        }
      }
    }
    if (i < attempts - 1) {
      await sleep(5000);
    }
  }
  return 'TIMEOUT';
}

export function scannerArgs(
  config: SonarConfig,
  options: ScanOptions
): string[] {
  const args: string[] = [
    `-Dsonar.host.url=${config.host}`,
    `-Dsonar.organization=${config.organization}`,
    `-Dsonar.projectKey=${config.projectKey}`,
    `-Dsonar.sources=${options.sources}`,
    `-Dsonar.sourceEncoding=UTF-8`,
    `-Dsonar.scm.provider=git`,
  ];
  if (options.lcov !== undefined) {
    args.push(`-Dsonar.javascript.lcov.reportPaths=${options.lcov}`);
  }
  if (options.exclusions !== undefined) {
    args.push(`-Dsonar.exclusions=${options.exclusions}`);
  }
  if (options.pullRequest !== undefined) {
    const pr = options.pullRequest;
    args.push(`-Dsonar.pullrequest.key=${pr.key}`);
    args.push(`-Dsonar.pullrequest.branch=${pr.branch}`);
    args.push(`-Dsonar.pullrequest.base=${pr.base}`);
    args.push(`-Dsonar.pullrequest.provider=github`);
    args.push(`-Dsonar.pullrequest.github.repository=${pr.repository}`);
  }
  return args;
}
