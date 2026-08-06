// Jest's manual-mock convention for scoped packages: any test that
// transitively imports this module gets the community in-memory mock
// automatically, with no per-file jest.mock() call required.
//
// Needed as of the course ride HUD wiring up `@/services/storage`
// (`app/courseRide.tsx`): the real native module is unavailable under Jest
// and throws at import time, which broke `app/__tests__/courseRide.test.tsx`
// even though that screen's tests never touch storage directly.
module.exports = require("@react-native-async-storage/async-storage/jest/async-storage-mock");
