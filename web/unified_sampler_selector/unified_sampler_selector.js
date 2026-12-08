import { app } from '../../../scripts/app.js';
import { setup, restore, persist } from './ui.js';

app.registerExtension({
    name: 'VicNodes.UnifiedSamplerSelector',
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== 'VicUnifiedSamplerSelector') return;
        const proto = nodeType.prototype;
        const created = proto.onNodeCreated;
        proto.onNodeCreated = function(...args) {
            const result = created?.apply(this, args);
            setup(this);
            return result;
        };
        const configured = proto.onConfigure;
        proto.onConfigure = function(info, ...args) {
            const result = configured?.call(this, info, ...args);
            restore(this, info);
            return result;
        };
        const serialized = proto.onSerialize;
        proto.onSerialize = function(data, ...args) {
            const result = serialized?.call(this, data, ...args);
            persist(this, data);
            return result;
        };
    },
});
