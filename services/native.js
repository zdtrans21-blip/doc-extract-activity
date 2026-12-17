'use strict';
const ruleKeys = Array.from({ length: 10 }, (_, i) => (i ? 'field_rules_' + (i + 1) : 'field_rules'));
module.exports = { ruleKeys };
