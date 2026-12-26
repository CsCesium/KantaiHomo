import BuildProfile from 'BuildProfile';
import { initializeReferenceChannel } from '../../../main/ets/features/referenceData/manifest';
import abilityTest from './Ability.test';
import referenceDataTest from './ReferenceData.test';
import referenceReadinessTest from './ReferenceReadiness.test';
import avatarTest from './Avatar.test';

export default function testsuite() {
  initializeReferenceChannel(BuildProfile.DEBUG);
  abilityTest();
  referenceDataTest();
  referenceReadinessTest();
  avatarTest();
}
