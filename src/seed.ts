import { blankState, installQuestionSets, questionSetSchema } from './model'
import sample from '../examples/route-map.json'

// Keep first-run state deterministic so that backup restore can recognise an untouched library.
export function seed() {
  const state = installQuestionSets(blankState(), [questionSetSchema.parse(sample)])
  for (const paper of state.papers) paper.createdAt = paper.updatedAt = '2026-01-01T00:00:00.000Z'
  return state
}
