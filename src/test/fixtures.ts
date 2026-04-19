import * as path from 'path';

/**
 * Absolute path to the bare fixture git repository.
 *
 * Use this in data-layer tests:
 *
 *   import { FIXTURE_REPO } from '../fixtures';
 *   // then pass FIXTURE_REPO to your GitRepository constructor
 */
export const FIXTURE_REPO: string = path.resolve(__dirname, '../../fixtures/repo.git');
