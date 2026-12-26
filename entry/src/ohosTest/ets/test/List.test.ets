import abilityTest from './Ability.test';
import referenceDataTest from './ReferenceData.test';
import referenceReadinessTest from './ReferenceReadiness.test';
import avatarTest from './Avatar.test';

export default function testsuite() {
  abilityTest();
  referenceDataTest();
  referenceReadinessTest();
  avatarTest();
}
