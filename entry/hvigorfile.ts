import { hvigor, HvigorNode, HvigorPlugin } from '@ohos/hvigor';
import { hapTasks, OhosHapContext, OhosPluginId } from '@ohos/hvigor-ohos-plugin';
import { stageReferenceData } from './compact-reference.cjs';

// Run after resource compilation and before either unsigned packaging or signing.
// The ohosTest target keeps its own unmodified resource directory.
const referenceData: HvigorPlugin = {
  pluginId: 'compact-reference-data',
  apply(node: HvigorNode) {
    hvigor.nodesEvaluated(() => {
      // The default target is absent when only building the device tests.
      if (!node.getTaskByName('default@PackageHap')) return;
      node.registerTask({
        name: 'default@PrepareReferenceData',
        dependencies: ['default@ProcessCompiledResources'],
        postDependencies: ['default@PackageHap'],
        run() {
          const context = node.getContext(OhosPluginId.OHOS_HAP_PLUGIN) as OhosHapContext;
          const release = context.getBuildMode() === 'release';
          const saved = stageReferenceData(node.getNodePath(), release);
          if (release) console.log('Bundled reference JSON saved ' + saved + ' bytes');
        }
      });
    });
  }
};

export default {
  system: hapTasks,
  plugins: [referenceData]
}
