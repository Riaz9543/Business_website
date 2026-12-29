/* Subscription usage limits. Client-side guardrails only; trusted backend enforcement is still required. */
(function(global){'use strict';
const PLANS=Object.freeze({free:{products:50,salesPerMonth:100,staff:1,historyDays:30,aiTokensPerSession:2000,aiSessionsPerDay:5},starter:{products:500,salesPerMonth:1000,staff:3,historyDays:365,aiTokensPerSession:5000,aiSessionsPerDay:20},professional:{products:2000,salesPerMonth:5000,staff:10,historyDays:1095,aiTokensPerSession:10000,aiSessionsPerDay:50},business:{products:10000,salesPerMonth:20000,staff:25,historyDays:null,aiTokensPerSession:20000,aiSessionsPerDay:100}});
let aiTokensUsed=0,aiRequestsToday=0,usageDay=new Date().toISOString().slice(0,10);
function currentPlan(){const p=String(global.state&&global.state.currentUser&&global.state.currentUser.plan||'free').toLowerCase();return PLANS[p]?p:'free';}
function limits(){return PLANS[currentPlan()];}
function monthlySalesCount(sales){const n=new Date();return(sales||[]).filter(s=>{const d=s.timestamp&&s.timestamp.toDate?s.timestamp.toDate():new Date(s.timestamp||0);return !Number.isNaN(d.getTime())&&d.getFullYear()===n.getFullYear()&&d.getMonth()===n.getMonth();}).length;}
function canAddProduct(products){return(products||[]).length<limits().products;}
function canCompleteSale(sales){return monthlySalesCount(sales)<limits().salesPerMonth;}
function rollDay(){const d=new Date().toISOString().slice(0,10);if(d!==usageDay){usageDay=d;aiRequestsToday=0;aiTokensUsed=0;}}
function canUseAI(){rollDay();return aiTokensUsed<limits().aiTokensPerSession&&aiRequestsToday<limits().aiSessionsPerDay;}
function recordAIUsage(m,fallback){rollDay();const t=Number(m&&(m.totalTokenCount||(Number(m.promptTokenCount||0)+Number(m.candidatesTokenCount||0)))||fallback||0);aiTokensUsed+=Number.isFinite(t)&&t>0?t:0;aiRequestsToday++;return{used:aiTokensUsed,limit:limits().aiTokensPerSession,remaining:Math.max(0,limits().aiTokensPerSession-aiTokensUsed)};}
function aiStatus(){return{used:aiTokensUsed,limit:limits().aiTokensPerSession,remaining:Math.max(0,limits().aiTokensPerSession-aiTokensUsed)};}
global.PlanLimits=Object.freeze({PLANS:PLANS,currentPlan:currentPlan,limits:limits,monthlySalesCount:monthlySalesCount,canAddProduct:canAddProduct,canCompleteSale:canCompleteSale,canUseAI:canUseAI,recordAIUsage:recordAIUsage,aiStatus:aiStatus});
})(window);
