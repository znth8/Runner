export const PROVIDER_DEFAULTS=Object.freeze([
 Object.freeze({id:"github-actions",enabled:false,freeTierVerified:false,estimatedCostMinor:null,reason:"ACCOUNT_QUOTA_AND_BILLING_NOT_VERIFIED"}),
 Object.freeze({id:"cloudflare-workers-builds",enabled:false,freeTierVerified:false,estimatedCostMinor:null,reason:"CURRENT_FREE_TIER_AND_BUILD_QUOTA_NOT_VERIFIED"}),
 Object.freeze({id:"circleci",enabled:false,freeTierVerified:false,estimatedCostMinor:null,reason:"CURRENT_PLAN_AND_BUILD_CREDITS_NOT_VERIFIED"}),
 Object.freeze({id:"local-runner",enabled:false,freeTierVerified:false,estimatedCostMinor:null,reason:"HOST_RESOURCE_COST_NOT_VERIFIED"})
]);
export function assertZeroCostProvider(profile){if(profile?.enabled!==true||profile.freeTierVerified!==true||profile.estimatedCostMinor!==0)throw new Error("PROVIDER_DISABLED_COST_UNVERIFIED");return true;}
