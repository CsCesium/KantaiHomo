import BuildProfile from 'BuildProfile';
import { initializeReferenceChannel } from '../../../main/ets/features/referenceData/manifest';
import abilityTest from './Ability.test';
import referenceDataTest from './ReferenceData.test';
import referenceReadinessTest from './ReferenceReadiness.test';
import avatarTest from './Avatar.test';
import airSimulationTest from './AirSimulation.test';

export default function testsuite() {
  // Hvigor always marks the ohosTest feature debuggable, even for a release target.
  // Use the requested build mode so the suite checks the matching application's channel.
  const mode: string = BuildProfile.BUILD_MODE_NAME;
  initializeReferenceChannel(mode === 'debug');
  abilityTest();
  referenceDataTest();
  referenceReadinessTest();
  avatarTest();
  airSimulationTest();
}
