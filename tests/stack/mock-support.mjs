import { platform } from '../support/mock.mjs';
await platform({after() {}},process.env.MOCK_KEY,process.env.MOCK_ORIGIN,18100);
