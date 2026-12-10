/** @type {import('jest').Config} */
module.exports = {
    preset: 'ts-jest',                     // Use ts-jest preset for TypeScript
    testEnvironment: 'node',               // Simulate Node.js environment
    roots: ['<rootDir>/test'],              // Your test files live in "test/"
    setupFiles: ['<rootDir>/test/setup-env.js'], // Loads .env.example so tests run without a manual .env
    moduleFileExtensions: ['ts', 'js', 'json', 'node'],
    transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
  },
    moduleNameMapper: {
      '^src/(.*)$': '<rootDir>/src/$1',     // Allow clean imports like src/xyz
      '^test/(.*)$': '<rootDir>/test/$1'
    },
    coverageProvider: 'v8',                 // istanbul breaks with the glob override in package.json; v8 does not
    coverageDirectory: 'coverage',          // Output coverage reports here
    collectCoverageFrom: [
      "src/**/*.{ts,js}",
      "!src/**/*.d.ts"
    ]
  };
  