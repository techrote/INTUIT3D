export function circleRequest({exportStep=false}={}){return {
 protocol:'intuit3d/kernel/analytic-profile-v7',requestId:'circular_adaptor',featureId:'adaptor_body',revision:8,units:'mm',exportStep,
 profile:{profileId:'adaptor_profile',thickness:12,boundary:[{id:'outer_circle',kind:'circle',center:{x:10,y:-5},radiusMm:30}],holes:[{id:'shaft_bore',x:10,y:-5,radiusMm:8}]},cuts:[
 {featureId:'bolt_one',kind:'circle',x:30,y:-5,radius:3,cutDepthMm:12},
 {featureId:'bolt_two',kind:'circle',x:-10,y:-5,radius:3,cutDepthMm:12},
 {featureId:'key_pocket',kind:'rectangle',x:10,y:15,width:10,depth:6,cutDepthMm:4}
 ]};}
export function obroundRequest({exportStep=false}={}){return {
 protocol:'intuit3d/kernel/analytic-profile-v7',requestId:'obround_mount',featureId:'obround_body',revision:3,units:'mm',exportStep,
 profile:{profileId:'obround_profile',thickness:8,boundary:[
 {id:'bottom',kind:'line',start:{x:-20,y:-15},end:{x:20,y:-15}},
 {id:'right_round',kind:'arc',start:{x:20,y:-15},end:{x:20,y:15},center:{x:20,y:0},radiusMm:15,startAngleRad:-Math.PI/2,sweepRad:Math.PI},
 {id:'top',kind:'line',start:{x:20,y:15},end:{x:-20,y:15}},
 {id:'left_round',kind:'arc',start:{x:-20,y:15},end:{x:-20,y:-15},center:{x:-20,y:0},radiusMm:15,startAngleRad:Math.PI/2,sweepRad:Math.PI}
 ],holes:[{id:'bore_left',x:-20,y:0,radiusMm:4},{id:'bore_right',x:20,y:0,radiusMm:4}]},cuts:[{featureId:'recess',kind:'rectangle',x:0,y:0,width:18,depth:10,cutDepthMm:3}]};}
export function polygonRequest({exportStep=false}={}){const p=[[-40,-30],[40,-30],[40,0],[10,0],[10,30],[-40,30]];return {
 protocol:'intuit3d/kernel/analytic-profile-v7',requestId:'stepped_support',featureId:'support_body',revision:2,units:'mm',exportStep,
 profile:{profileId:'support_profile',thickness:10,boundary:p.map(([x,y],i)=>({id:'edge'+i,kind:'line',start:{x,y},end:{x:p[(i+1)%p.length][0],y:p[(i+1)%p.length][1]}})),holes:[{id:'mount_one',x:-25,y:15,radiusMm:4},{id:'mount_two',x:25,y:-15,radiusMm:4}]},cuts:[{featureId:'blind_round',kind:'circle',x:-15,y:-10,radius:6,cutDepthMm:5}]};}
export function counterboreRequest({exportStep=false}={}){return {
 protocol:'intuit3d/kernel/analytic-profile-v7',requestId:'stepped_bearing_collar',featureId:'collar_body',revision:4,units:'mm',exportStep,
 profile:{profileId:'collar_profile',thickness:16,boundary:[{id:'outer_circle',kind:'circle',center:{x:0,y:0},radiusMm:30}],holes:[{id:'shaft_void',x:0,y:0,radiusMm:8}]},cuts:[
 {featureId:'bearing_seat',kind:'circle',x:0,y:0,radius:18,cutDepthMm:6},
 {featureId:'mounting_bore',kind:'circle',x:24,y:0,radius:2.5,cutDepthMm:16}
 ]};}
