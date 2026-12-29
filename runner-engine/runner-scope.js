export const RUNNER_REPOSITORY = "znth8/Runner";
export const RUNNER_REPOSITORY_ID = "1515873596";

export function assertRunnerRepository(repository) {
  if (typeof repository !== "string" || repository.toLowerCase() !== RUNNER_REPOSITORY.toLowerCase()) {
    throw new Error("RUNNER_REPOSITORY_SCOPE_VIOLATION");
  }
  return RUNNER_REPOSITORY;
}

export function assertRunnerOnlyProfiles(profiles) {
  if (!Array.isArray(profiles) || profiles.length !== 1) {
    throw new Error("RUNNER_SINGLE_REPOSITORY_PROFILE_REQUIRED");
  }
  assertRunnerRepository(profiles[0]?.repository);
  return profiles;
}

export function assertRunnerOnlyRepositories(repositories) {
  if (!Array.isArray(repositories) || repositories.length !== 1) {
    throw new Error("RUNNER_SINGLE_REPOSITORY_SCOPE_REQUIRED");
  }
  assertRunnerRepository(repositories[0]);
  return repositories;
}
