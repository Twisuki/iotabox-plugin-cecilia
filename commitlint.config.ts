export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      [
        "feat",
        "fix",
        "refactor",
        "perf",
        "docs",
        "style",
        "build",
        "ci",
        "chore",
        "revert",
      ],
    ],
    "scope-enum": [
      2,
      "always",
      [
        "plugin",
        "gateway",
        "shared",
        "repo",
        "deps",
        "release",
      ],
    ],
    "body-empty": [2, "always"],
    "header-max-length": [2, "always", 100],
  },
}
