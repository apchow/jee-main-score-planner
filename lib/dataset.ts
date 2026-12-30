import {
  getCoverageMetadata,
  getDatasetVersion,
  getObservationsByVersion,
  listDatasetVersions,
} from './db';
import type { DatasetResponse, Observation } from './types';

export interface DatasetSelectionInput {
  version?: string;
  demo?: boolean;
}

export interface ResolvedDataset {
  response: DatasetResponse;
  observations: Observation[];
}

export class DatasetSelectionError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DatasetSelectionError';
    this.status = status;
  }
}

export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE?.trim().toLowerCase() === 'true';
}

export function parseDemoFlag(value: string | null | undefined): boolean {
  return value !== null && value !== undefined && ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/**
 * Resolve a single dataset for all public endpoints. Demo metadata and rows are
 * never combined with the ordinary published collection.
 */
export function resolveDataset(input: DatasetSelectionInput = {}): ResolvedDataset {
  const demoMode = isDemoModeEnabled();
  const requestedDemo = input.demo === true;
  if (requestedDemo && !demoMode) {
    throw new DatasetSelectionError(403, 'Demo datasets are disabled. Set DEMO_MODE=true for a local demo preview.');
  }

  // Ordinary requests always use the published, non-demo collection. Demo
  // rows are selected only through an explicit demo request.
  const publishedVersions = requestedDemo ? [] : listDatasetVersions();
  const useDemo = requestedDemo;
  const demoVersions = useDemo ? listDatasetVersions({ demoOnly: true }) : [];
  let versions = useDemo ? demoVersions : publishedVersions;
  let selectedVersion = null as DatasetResponse['selectedVersion'];

  if (input.version) {
    // Look up with demo metadata included so the route can give a deliberate
    // error instead of silently returning an empty real-dataset response.
    const requestedVersion = getDatasetVersion(input.version, { includeDemo: true });
    if (!requestedVersion) {
      throw new DatasetSelectionError(404, `Dataset version "${input.version}" was not found.`);
    }
    if (requestedVersion.isDemo) {
      if (!demoMode || !requestedDemo) {
        throw new DatasetSelectionError(
          403,
          'Demo dataset selection requires DEMO_MODE=true and an explicit demo selection.',
        );
      }
      // Demo versions require both demo mode and an explicit demo selection;
      // no real rows are ever combined with them.
      selectedVersion = requestedVersion;
      versions = listDatasetVersions({ demoOnly: true });
    } else {
      if (requestedDemo) {
        throw new DatasetSelectionError(400, 'Choose either a published version or demo mode, not both.');
      }
      selectedVersion = requestedVersion;
      versions = listDatasetVersions();
    }
  } else {
    selectedVersion = versions[0] ?? null;
  }

  const selectedIsDemo = selectedVersion?.isDemo === true;
  const queryOptions = selectedIsDemo || useDemo
    ? { includeDemo: true, demo: true }
    : {};
  const observations = selectedVersion
    ? getObservationsByVersion(selectedVersion.version, queryOptions)
    : [];
  const coverage = getCoverageMetadata(
    selectedVersion?.version,
    selectedVersion ? queryOptions : useDemo ? { demo: true } : {},
  );

  return {
    response: {
      versions,
      selectedVersion,
      coverage,
      isDemo: selectedIsDemo,
      demoMode,
    },
    observations,
  };
}
