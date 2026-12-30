import type { NextConfig } from 'next';

const dataFiles = [
  './data/real-observations.csv',
  './data/real-observations-expanded.csv',
  './data/real-observations-historical.csv',
  './data/real-observations-subjects-combined.csv',
  './database/schema.sql',
];

const nextConfig: NextConfig = {
  // node:sqlite is a Node built-in, not an npm package to externalize.
  // Include the validated snapshots explicitly for serverless API traces.
  outputFileTracingIncludes: {
    '/api/datasets': dataFiles,
    '/api/predict': dataFiles,
    '/api/accuracy': dataFiles,
    '/api/admin/login': dataFiles,
    '/api/admin/logout': dataFiles,
    '/api/admin/publish': dataFiles,
    '/api/admin/validate': dataFiles,
  },
};

export default nextConfig;
