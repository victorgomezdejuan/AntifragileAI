import { advanceStorageGeneration, getStorageGeneration } from '../storageGeneration';

it('the storage generation changes only when it is advanced', () => {
  const before = getStorageGeneration();
  expect(getStorageGeneration()).toBe(before);
  advanceStorageGeneration();
  expect(getStorageGeneration()).not.toBe(before);
});
