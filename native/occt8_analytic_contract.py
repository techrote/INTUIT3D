"""Pinned analytic-profile v7. Exact curves, fixed contact refusal, no healing."""
from __future__ import annotations
import math
import re

SCHEMA = 'intuit3d/kernel/analytic-profile-v7'
EPS = 1e-6
TAU = 2 * math.pi
ID = re.compile(r'^[A-Za-z][A-Za-z0-9_.:-]{0,127}$')

def require(v, message):
    if not v:
        raise ValueError('OCCT8 analytic profile: ' + message)

def fields(v, keys, label):
    require(isinstance(v, dict) and set(v) == set(keys), label + ' fields')
    return v

def number(v, label, positive=False):
    require(type(v) in (int, float) and math.isfinite(v) and abs(v) <= 1e6
            and (not positive or v >= 1e-6), label + ' numeric range')
    return v

def identity(v, label):
    require(isinstance(v, str) and ID.fullmatch(v), label + ' identity')
    return v

def point(p, label):
    fields(p, ('x', 'y'), label)
    return (number(p['x'], label + '.x'), number(p['y'], label + '.y'))

def xy(p): return p['x'], p['y']
def sub(a,b): return (a[0]-b[0], a[1]-b[1])
def dot(a,b): return a[0]*b[0]+a[1]*b[1]
def cross(a,b): return a[0]*b[1]-a[1]*b[0]
def at(a,d,t): return a[0]+d[0]*t, a[1]+d[1]*t
def near(a,b):
    return type(a) in (int,float) and math.isfinite(a) and abs(a-b) <= max(1e-7, abs(b)*1e-10)

def on_arc(c,p):
    if c['kind'] == 'circle': return True
    center=xy(c['center'])
    angle=math.atan2(p[1]-center[1],p[0]-center[0])
    progress=(angle-c['startAngleRad'] if c['sweepRad']>0 else c['startAngleRad']-angle)%TAU
    return progress<=abs(c['sweepRad'])+EPS/c['radiusMm'] or math.dist(p,xy(c['start']))<=EPS

def curve_distance(p,c):
    if c['kind']=='circle': return abs(math.dist(p,xy(c['center']))-c['radiusMm'])
    a,b=xy(c['start']),xy(c['end'])
    if c['kind']=='line':
        d=sub(b,a)
        return math.dist(p,at(a,d,max(0,min(1,dot(sub(p,a),d)/dot(d,d)))))
    best=min(math.dist(p,a),math.dist(p,b))
    return min(best,abs(math.dist(p,xy(c['center']))-c['radiusMm'])) if on_arc(c,p) else best

def intersections(a,b):
    if a['kind']=='line' and b['kind']=='line':
        u,v,w=sub(xy(a['end']),xy(a['start'])),sub(xy(b['end']),xy(b['start'])),sub(xy(b['start']),xy(a['start']))
        det=cross(u,v)
        if abs(det)<=1e-12*math.hypot(*u)*math.hypot(*v):
            if min(curve_distance(xy(a['start']),b),curve_distance(xy(a['end']),b),curve_distance(xy(b['start']),a),curve_distance(xy(b['end']),a))<=EPS: return None
            return []
        t,s=cross(w,v)/det,cross(w,u)/det
        slack=EPS/min(math.hypot(*u),math.hypot(*v))
        return [at(xy(a['start']),u,t)] if -slack<=t<=1+slack and -slack<=s<=1+slack else []
    if a['kind']=='line' or b['kind']=='line':
        line,c=(a,b) if a['kind']=='line' else (b,a)
        d,f=sub(xy(line['end']),xy(line['start'])),sub(xy(line['start']),xy(c['center']))
        aa,bb,cc=dot(d,d),2*dot(f,d),dot(f,f)-c['radiusMm']**2
        disc=bb*bb-4*aa*cc
        uncertainty=4*aa*c['radiusMm']*EPS
        if disc < -uncertainty: return []
        root=math.sqrt(max(0,disc))
        ts=[-bb/(2*aa)] if abs(disc)<=uncertainty else [(-bb-root)/(2*aa),(-bb+root)/(2*aa)]
        slack=EPS/math.sqrt(aa)
        ps=[at(xy(line['start']),d,t) for t in ts if -slack<=t<=1+slack]
        return [p for p in ps if on_arc(c,p)]
    ca,cb=xy(a['center']),xy(b['center'])
    d,r,s=math.dist(ca,cb),a['radiusMm'],b['radiusMm']
    if d<=EPS and abs(r-s)<=EPS: return None
    if d<=EPS or d>r+s+EPS or d<abs(r-s)-EPS: return []
    v=sub(cb,ca)
    along=(r*r-s*s+d*d)/(2*d)
    h2=r*r-along*along
    if h2<-(r+s)*EPS: return []
    h=math.sqrt(max(0,h2));p=at(ca,v,along/d);o=(-v[1]*h/d,v[0]*h/d)
    ps=[p] if h<EPS else [(p[0]+o[0],p[1]+o[1]),(p[0]-o[0],p[1]-o[1])]
    return [q for q in ps if on_arc(a,q) and on_arc(b,q)]

def inside(boundary,p):
    if len(boundary)==1: return math.dist(p,xy(boundary[0]['center']))<boundary[0]['radiusMm']-EPS
    for theta in (0,.371,.913,1.337):
        co,si=math.cos(theta),math.sin(theta)
        def rot(q):
            x,y=q[0]-p[0],q[1]-p[1]
            return x*co+y*si,-x*si+y*co
        count=0;bad=False
        for c in boundary:
            if c['kind']=='line':
                a,b=rot(xy(c['start'])),rot(xy(c['end']))
                if abs(a[1])<=EPS or abs(b[1])<=EPS: bad=True;break
                if (a[1]>0)!=(b[1]>0):
                    x=a[0]-a[1]*(b[0]-a[0])/(b[1]-a[1])
                    if abs(x)<=EPS: bad=True;break
                    if x>0: count+=1
            else:
                center=rot(xy(c['center']));r=c['radiusMm']
                if abs(abs(center[1])-r)<=EPS: bad=True;break
                if abs(center[1])>r: continue
                delta=math.sqrt(r*r-center[1]*center[1])
                for x in (center[0]-delta,center[0]+delta):
                    q=(p[0]+x*co,p[1]+x*si)
                    if not on_arc(c,q):continue
                    if math.dist(q,xy(c['start']))<=EPS or math.dist(q,xy(c['end']))<=EPS or abs(x)<=EPS: bad=True;break
                    if x>0:count+=1
        if not bad:return count%2==1
    raise ValueError('ambiguous analytic containment')

def geometry(boundary):
    require(isinstance(boundary,list) and 1<=len(boundary)<=64,'boundary budget')
    ids=set();area=0;perimeter=0;bounds=[]
    for c in boundary:
        identity(c.get('id'),'curve');require(c['id'] not in ids,'duplicate curve ID');ids.add(c['id'])
        kind=c.get('kind')
        if kind=='circle':
            fields(c,('id','kind','center','radiusMm'),'circle');require(len(boundary)==1,'sole circle required')
            center=point(c['center'],'center');r=number(c['radiusMm'],'radius',True)
            area=math.pi*r*r;perimeter=TAU*r;bounds.extend([(center[0]-r,center[1]-r),(center[0]+r,center[1]+r)])
            continue
        require(kind in ('line','arc'),'curve kind')
        fields(c,('id','kind','start','end') if kind=='line' else ('id','kind','center','start','end','radiusMm','startAngleRad','sweepRad'),'curve')
        a,b=point(c['start'],'start'),point(c['end'],'end');require(math.dist(a,b)>=EPS,'degenerate edge');bounds.extend([a,b])
        if kind=='line':area+=cross(a,b)/2;perimeter+=math.dist(a,b);continue
        center=point(c['center'],'center');r=number(c['radiusMm'],'radius',True);angle=number(c['startAngleRad'],'angle');sweep=number(c['sweepRad'],'sweep')
        require(EPS<=abs(sweep)<TAU-1e-8,'arc sweep range')
        require(math.dist(a,(center[0]+r*math.cos(angle),center[1]+r*math.sin(angle)))<=1e-8 and math.dist(b,(center[0]+r*math.cos(angle+sweep),center[1]+r*math.sin(angle+sweep)))<=1e-8,'arc endpoints disagree')
        area+=(center[0]*(b[1]-a[1])-center[1]*(b[0]-a[0])+r*r*sweep)/2;perimeter+=r*abs(sweep)
        for angle in (0,math.pi/2,math.pi,3*math.pi/2):
            p=(center[0]+r*math.cos(angle),center[1]+r*math.sin(angle))
            if on_arc(c,p):bounds.append(p)
    if len(boundary)>1:
        for i,c in enumerate(boundary):require(math.dist(xy(c['end']),xy(boundary[(i+1)%len(boundary)]['start']))<=1e-8,'open boundary')
        for i,a in enumerate(boundary):
            for j in range(i+1,len(boundary)):
                hits=intersections(a,boundary[j]);require(hits is not None,'coincident or ambiguous curves')
                allowed=[]
                if j==i+1:allowed.append(xy(a['end']))
                if i==0 and j==len(boundary)-1:allowed.append(xy(boundary[j]['end']))
                require(all(any(math.dist(p,q)<=EPS for q in allowed) for p in hits),'self intersection')
    require(area>EPS,'positive CCW area required')
    return {'area':area,'perimeter':perimeter,'bounds':{'xmin':min(p[0] for p in bounds),'xmax':max(p[0] for p in bounds),'ymin':min(p[1] for p in bounds),'ymax':max(p[1] for p in bounds)}}

def separate(a,b):
    if a['kind']=='circle' and b['kind']=='circle':return math.hypot(a['x']-b['x'],a['y']-b['y'])>a['radius']+b['radius']+EPS
    if a['kind']=='rectangle' and b['kind']=='rectangle':return abs(a['x']-b['x'])>(a['width']+b['width'])/2+EPS or abs(a['y']-b['y'])>(a['depth']+b['depth'])/2+EPS
    c,r=(a,b) if a['kind']=='circle' else (b,a)
    return math.hypot(max(0,abs(c['x']-r['x'])-r['width']/2),max(0,abs(c['y']-r['y'])-r['depth']/2))>c['radius']+EPS

def enclosed_profile_void(profile,cut):
    # Exact semantic coincidence, never an inferred/fuzzy centre match.
    if cut['kind']!='circle' or profile['thickness']-cut['cutDepthMm']<EPS:return None
    return next((h for h in profile['holes'] if h['x']==cut['x'] and h['y']==cut['y'] and cut['radius']>h['radiusMm']+EPS),None)

def contained(boundary,c):
    if not inside(boundary,(c['x'],c['y'])):return False
    if c['kind']=='circle':return all(curve_distance((c['x'],c['y']),e)>c['radius']+EPS for e in boundary)
    x0,x1=c['x']-c['width']/2,c['x']+c['width']/2;y0,y1=c['y']-c['depth']/2,c['y']+c['depth']/2
    ps=[(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
    for i,p in enumerate(ps):
        if not inside(boundary,p):return False
        q=ps[(i+1)%4];edge={'kind':'line','start':dict(zip(('x','y'),p)),'end':dict(zip(('x','y'),q))}
        for b in boundary:
            hits=intersections(edge,b)
            if hits is None or hits or curve_distance(p,b)<=EPS or curve_distance(q,b)<=EPS:return False
    return True

def validate_analytic_request(q):
    fields(q,('protocol','requestId','featureId','revision','units','exportStep','profile','cuts'),'request')
    require(q['protocol']==SCHEMA and q['units']=='mm' and type(q['exportStep']) is bool and type(q['revision']) is int and 0<=q['revision']<2**53,'header')
    identity(q['requestId'],'request');identity(q['featureId'],'body')
    p=fields(q['profile'],('profileId','thickness','boundary','holes'),'profile')
    identity(p['profileId'],'profile');require(p['profileId']!=q['featureId'],'profile/body collision');number(p['thickness'],'thickness',True)
    g=geometry(p['boundary']);ids={p['profileId'],q['featureId']};all_shapes=[]
    require(isinstance(p['holes'],list) and len(p['holes'])<=64 and isinstance(q['cuts'],list) and len(q['cuts'])<=16,'hole/cut budget')
    for h in p['holes']:
        fields(h,('id','x','y','radiusMm'),'hole');identity(h['id'],'hole');require(h['id'] not in ids,'duplicate semantic ID');ids.add(h['id'])
        number(h['x'],'hole x');number(h['y'],'hole y');number(h['radiusMm'],'hole radius',True)
        c={'kind':'circle','x':h['x'],'y':h['y'],'radius':h['radiusMm'],'voidId':h['id']}
        require(contained(p['boundary'],c) and all(separate(c,a) for a in all_shapes),'hole outside, overlapping or touching');all_shapes.append(c)
    for c in q['cuts']:
        fields(c,('featureId','kind','x','y','radius','cutDepthMm') if c.get('kind')=='circle' else ('featureId','kind','x','y','width','depth','cutDepthMm'),'cut')
        identity(c['featureId'],'cut');require(c['featureId'] not in ids,'duplicate semantic ID');ids.add(c['featureId'])
        require(c['kind'] in ('circle','rectangle'),'cut kind');number(c['x'],'cut x');number(c['y'],'cut y');number(c['cutDepthMm'],'cut depth',True);require(c['cutDepthMm']<=p['thickness'],'depth exceeds stock')
        floor=p['thickness']-c['cutDepthMm']
        require(floor==0 or floor>=EPS,'blind cut leaves less than 0.000001 mm of material; choose an explicit through cut or a thicker floor')
        if c['kind']=='circle':number(c['radius'],'cut radius',True)
        else:number(c['width'],'cut width',True);number(c['depth'],'cut height',True)
        enclosed=enclosed_profile_void(p,c)
        require(contained(p['boundary'],c) and all((enclosed and a.get('voidId')==enclosed['id']) or separate(c,a) for a in all_shapes),'cut outside, overlapping or touching');all_shapes.append(c)
    require(g['area']-sum(math.pi*h['radiusMm']**2 for h in p['holes'])>EPS,'nonpositive material')
    return q

def expected_analytic_metrics(q):
    p=q['profile'];g=geometry(p['boundary']);t=p['thickness']
    area=g['area']-sum(math.pi*h['radiusMm']**2 for h in p['holes']);perimeter=g['perimeter']+sum(TAU*h['radiusMm'] for h in p['holes'])
    volume=area*t;surface=2*area+perimeter*t;faces=len(p['boundary'])+2+len(p['holes'])
    cylinders=[{'x':c['center']['x'],'y':c['center']['y'],'radius':c['radiusMm']} for c in p['boundary'] if c['kind']!='line']+[{'x':h['x'],'y':h['y'],'radius':h['radiusMm']} for h in p['holes']]
    for c in q['cuts']:
        enclosed=enclosed_profile_void(p,c);inner=enclosed['radiusMm'] if enclosed else 0
        circular=c['kind']=='circle';a=math.pi*(c['radius']**2-inner**2) if circular else c['width']*c['depth'];per=TAU*(c['radius']-inner) if circular else 2*(c['width']+c['depth'])
        volume-=a*c['cutDepthMm'];surface+=per*c['cutDepthMm'];faces+=(1 if circular else 4)+(0 if c['cutDepthMm']==t else 1)
        if c['cutDepthMm']==t:surface-=2*a
        if circular:cylinders.append({'x':c['x'],'y':c['y'],'radius':c['radius']})
    cylinders.sort(key=lambda c:(c['x'],c['y'],c['radius']))
    return {'volumeMm3':volume,'surfaceAreaMm2':surface,'solidCount':1,'shellCount':1,'faceCount':faces,'boundsMm':{**g['bounds'],'zmin':0,'zmax':t},'cylindricalWalls':cylinders}

def validate_analytic_result(q,r):
    fields(r,('protocol','requestId','featureId','revision','backend','occtVersion','status','units','source','stepReadback','stepWritten'),'response')
    require(all(r[k]==q[k] for k in ('protocol','requestId','featureId','revision','units')) and r['backend']=='OCCT-cxx-8.0.1' and r['occtVersion']=='8.0.1' and r['status']=='validated_exact' and type(r['revision']) is int and type(r['stepWritten']) is bool and r['stepWritten']==q['exportStep'],'source/version fence')
    e=expected_analytic_metrics(q)
    for label in ('source','stepReadback') if q['exportStep'] else ('source',):
        m=fields(r[label],('valid','solidCount','shellCount','faceCount','volumeMm3','surfaceAreaMm2','boundsMm','cylindricalWalls'),label)
        require(m['valid'] is True and all(type(m[k]) is int and m[k]==e[k] for k in ('solidCount','shellCount','faceCount')) and near(m['volumeMm3'],e['volumeMm3']) and near(m['surfaceAreaMm2'],e['surfaceAreaMm2']),label+' topology or mass mismatch')
        fields(m['boundsMm'],e['boundsMm'],label+' bounds');require(all(near(m['boundsMm'][k],v) for k,v in e['boundsMm'].items()),label+' displaced bounds')
        require(isinstance(m['cylindricalWalls'],list) and len(m['cylindricalWalls'])==len(e['cylindricalWalls']),label+' cylinder count')
        for a,b in zip(m['cylindricalWalls'],e['cylindricalWalls']):
            fields(a,('x','y','radius','axisZ'),'cylinder');require(all(near(a[k],b[k]) for k in ('x','y','radius')) and type(a['axisZ']) in (int,float) and near(abs(a['axisZ']),1),label+' displaced cylinder')
    require(q['exportStep'] or r['stepReadback'] is None,'unrequested STEP')
    return r

def canonical_analytic_request(q):
    p=q['profile'];lines=['INTUIT3D_OCCT8_ANALYTIC_PROFILE_V7',f"{q['requestId']} {q['featureId']} {q['revision']} {int(q['exportStep'])}",f"{p['profileId']} {p['thickness']:.17g} {len(p['boundary'])} {len(p['holes'])} {len(q['cuts'])}"]
    for c in p['boundary']:
        values=[]
        if c['kind']=='circle':kind='C';values=[c['center']['x'],c['center']['y'],c['radiusMm']]
        elif c['kind']=='line':kind='L';values=[c['start']['x'],c['start']['y'],c['end']['x'],c['end']['y']]
        else:kind='A';values=[c['start']['x'],c['start']['y'],c['end']['x'],c['end']['y'],c['center']['x'],c['center']['y'],c['radiusMm'],c['startAngleRad'],c['sweepRad']]
        lines.append(c['id']+' '+kind+' '+' '.join(format(v,'.17g') for v in values))
    for h in p['holes']:lines.append(h['id']+' '+' '.join(format(h[k],'.17g') for k in ('x','y','radiusMm')))
    for c in q['cuts']:
        values=[c['x'],c['y'],c['radius'] if c['kind']=='circle' else c['width'],0 if c['kind']=='circle' else c['depth'],c['cutDepthMm']]
        lines.append(c['featureId']+' '+('C' if c['kind']=='circle' else 'R')+' '+' '.join(format(v,'.17g') for v in values))
    return '\n'.join(lines)+'\n'
