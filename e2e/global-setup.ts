import { startCouch, stopCouch } from './stack';

export default async () => {
  await startCouch();
  return stopCouch;
};
