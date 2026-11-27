// @actual-app/core's shared code (months.currentMonth and friends) reads Node's `global`. Must be imported first.
Object.assign(globalThis, { global: globalThis })
