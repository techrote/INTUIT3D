"""Source guards are distinct from real pinned worker runs below."""
from pathlib import Path
import copy
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'native'))
from occt8_analytic_contract import validate_analytic_request,expected_analytic_metrics,canonical_analytic_request,validate_analytic_result
from occt8_bridge import execute,canonical_request
from protocol import validate_result

NAMES=('occt8-circular-adaptor','occt8-obround-mount','occt8-stepped-support-voids','occt8-stepped-bearing-collar')
def request(name=NAMES[0],export=True):
    q=json.loads((ROOT/'native'/'examples'/(name+'.request.json')).read_text())
    q['exportStep']=export
    return q

class AnalyticContract(unittest.TestCase):
    def test_fixtures_and_analytic_volume(self):
        for name in NAMES:
            q=request(name);self.assertEqual(validate_analytic_request(q),q)
            m=expected_analytic_metrics(q);self.assertGreater(m['volumeMm3'],0)
            wire=canonical_analytic_request(q);self.assertTrue(wire.startswith('INTUIT3D_OCCT8_ANALYTIC_PROFILE_V7\n'))
        q=request();q['cuts']=[];m=expected_analytic_metrics(q)
        self.assertAlmostEqual(m['volumeMm3'],math.pi*(900-64)*12,places=8)
        self.assertEqual(m['faceCount'],4)
        q=request(NAMES[1]);m=expected_analytic_metrics(q)
        self.assertAlmostEqual(m['volumeMm3'],(1200+193*math.pi)*8-540,places=8)

    def test_contract_negative_controls(self):
        edits=[
            lambda q:q.update(units='inch'),lambda q:q.update(revision=-1),
            lambda q:q.update(featureId=q['profile']['profileId']),
            lambda q:q['profile']['holes'][0].update(x=32),
            lambda q:q['profile']['holes'][0].update(x=32-.5e-6),
            lambda q:q['cuts'][0].update(x=10),lambda q:q['cuts'][0].update(cutDepthMm=13),
            lambda q:q['cuts'][1].update(featureId=q['cuts'][0]['featureId']),
            lambda q:q['cuts'][1].update(x=30),lambda q:q['profile']['boundary'][0].update(radiusMm=float('nan')),
        ]
        for edit in edits:
            q=request();edit(q)
            with self.assertRaises(ValueError):validate_analytic_request(q)
        q=request(NAMES[1]);q['profile']['boundary'][1]['radiusMm']=16
        with self.assertRaises(ValueError):validate_analytic_request(q)

    def test_concentric_counterbore_and_boundary_refusals(self):
        q=request(NAMES[3]);validate_analytic_request(q);m=expected_analytic_metrics(q)
        volume=math.pi*(30**2-8**2)*16-math.pi*(18**2-8**2)*6-math.pi*2.5**2*16
        area=2*math.pi*(30**2-8**2)+2*math.pi*(30+8)*16+2*math.pi*(18-8)*6+2*math.pi*2.5*16-2*math.pi*2.5**2
        self.assertAlmostEqual(m['volumeMm3'],volume,places=7);self.assertAlmostEqual(m['surfaceAreaMm2'],area,places=7)
        for patch in ({'x':1e-12},{'x':.001},{'x':12},{'cutDepthMm':16},{'cutDepthMm':16-.5e-6},{'radius':8},{'radius':7},{'radius':8+.5e-6},{'radius':30}):
            bad=copy.deepcopy(q);bad['cuts'][0].update(patch)
            with self.assertRaises(ValueError):validate_analytic_request(bad)
        bad=copy.deepcopy(q);bad['profile']['holes'].append({'id':'other_void','x':13,'y':0,'radiusMm':2})
        with self.assertRaises(ValueError):validate_analytic_request(bad)

    def test_blind_floor_refusal_band_preserves_explicit_depth(self):
        for kind in ('circle','rectangle'):
            q=request();q['cuts']=[next(c for c in q['cuts'] if c['kind']==kind)]
            for floor in (.9e-6,1e-7,1e-8):
                q['cuts'][0]['cutDepthMm']=q['profile']['thickness']-floor
                with self.assertRaisesRegex(ValueError,'blind cut leaves less'):validate_analytic_request(q)
            for floor in (0,1.1e-6,2e-6):
                depth=q['profile']['thickness']-floor;q['cuts'][0]['cutDepthMm']=depth
                self.assertEqual(validate_analytic_request(q)['cuts'][0]['cutDepthMm'],depth)

    def test_report_wrong_shape_and_identity(self):
        q=request(export=False);e=expected_analytic_metrics(q);e['valid']=True
        for c in e['cylindricalWalls']:c['axisZ']=1
        report={k:q[k] for k in ('protocol','requestId','featureId','revision','units')}
        report.update(backend='OCCT-cxx-8.0.1',occtVersion='8.0.1',status='validated_exact',source=e,stepReadback=None,stepWritten=False)
        validate_analytic_result(q,report)
        for path in [('source','volumeMm3'),('source','solidCount'),('source','faceCount')]:
            wrong=copy.deepcopy(report);wrong[path[0]][path[1]]+=1
            with self.assertRaises(ValueError):validate_analytic_result(q,wrong)
        for axis in ('1', True):
            wrong=copy.deepcopy(report);wrong['source']['cylindricalWalls'][0]['axisZ']=axis
            with self.assertRaises(ValueError):validate_analytic_result(q,wrong)
        wrong=copy.deepcopy(report);wrong['stepWritten']=0
        with self.assertRaises(ValueError):validate_analytic_result(q,wrong)
        wrong=copy.deepcopy(report);wrong['featureId']='other_body'
        with self.assertRaises(ValueError):validate_analytic_result(q,wrong)

@unittest.skipUnless(os.environ.get('INTUIT3D_OCCT8_WORKER'),'real pinned OCCT8 executable unavailable')
class PinnedAnalyticPhysical(unittest.TestCase):
    def test_real_unicode_request_report_and_step_paths(self):
        worker=Path(os.environ['INTUIT3D_OCCT8_WORKER'])
        old=json.loads((ROOT/'native'/'examples'/'plate-two-holes.request.json').read_text())
        with tempfile.TemporaryDirectory(prefix='intuit3d-unicode-') as folder:
            # BMP and non-BMP characters exercise Windows UTF-16 arguments and
            # every request/report/STEP path boundary, not only the final copy.
            folder=Path(folder)/'owner path-\u0394-\u96f6-\U0001f6e0';folder.mkdir()
            for index,q in enumerate((old,request(NAMES[3]))):
                wire=folder/f'input-\u0394-{index}.txt'
                report=folder/f'report-\u96f6-{index}.json'
                step=folder/f'part-\U0001f6e0-{index}.step'
                wire.write_text(canonical_request(q),encoding='utf-8')
                run=subprocess.run([str(worker),str(wire),str(report),str(step)],capture_output=True,timeout=30)
                self.assertEqual(run.returncode,0,run.stderr.decode('utf-8',errors='replace'))
                result=json.loads(report.read_text(encoding='utf-8'))
                if index:validate_analytic_result(q,result)
                else:validate_result(q,result,expected_backend='OCCT-cxx-8.0.1',expected_version='8.0.1')
                self.assertTrue(result['source']['valid']);self.assertTrue(result['stepReadback']['valid'])
                self.assertEqual(result['source']['solidCount'],1)
                self.assertEqual(result['stepReadback']['solidCount'],1)
                self.assertIn(b'ISO-10303-21;',step.read_bytes())
                self.assertFalse(Path(str(report)+'.pending').exists())

    def test_real_curves_voids_blind_through_and_retrospective_depth(self):
        worker=Path(os.environ['INTUIT3D_OCCT8_WORKER'])
        with tempfile.TemporaryDirectory(prefix='intuit3d-v7-physical-') as folder:
            digests=[]
            for name in NAMES:
                original=request(name)
                for thickness in (original['profile']['thickness'],original['profile']['thickness']+5):
                    q=copy.deepcopy(original);old=q['profile']['thickness'];q['profile']['thickness']=thickness
                    if thickness!=old:q['revision']+=1
                    for c in q['cuts']:
                        if c['cutDepthMm']==old:c['cutDepthMm']=thickness
                    path=Path(folder)/(name+'-'+str(thickness)+'.step')
                    result=execute(q,worker=worker,step_output=path)
                    self.assertEqual(result['status'],'validated_exact',result)
                    self.assertEqual(result['source']['solidCount'],1)
                    self.assertEqual(result['source']['boundsMm']['zmax'],thickness)
                    self.assertEqual(result['source']['faceCount'],expected_analytic_metrics(q)['faceCount'])
                    data=path.read_bytes();digest=hashlib.sha256(data).hexdigest()
                    self.assertEqual(digest,result['stepSha256']);self.assertIn(b'ISO-10303-21;',data)
                    self.assertAlmostEqual(result['source']['volumeMm3'],expected_analytic_metrics(q)['volumeMm3'],places=6)
                    digests.append(digest)
            self.assertEqual(len(set(digests)),2*len(NAMES))

    def test_raw_native_gate_rejects_self_intersection_and_outside_void(self):
        worker=Path(os.environ['INTUIT3D_OCCT8_WORKER'])
        with tempfile.TemporaryDirectory(prefix='intuit3d-v7-negative-') as folder:
            folder=Path(folder)
            outside=request();outside['profile']['holes'][0]['x']=90
            crossed=request();crossed['profile']['holes']=[];crossed['cuts']=[]
            vertices=[(-20,-20),(20,20),(-20,20),(20,-20),(30,-20),(30,30),(-30,30),(-30,-20)]
            crossed['profile']['boundary']=[{'id':'edge'+str(i),'kind':'line','start':{'x':p[0],'y':p[1]},'end':{'x':vertices[(i+1)%len(vertices)][0],'y':vertices[(i+1)%len(vertices)][1]}} for i,p in enumerate(vertices)]
            offset=request(NAMES[3]);offset['cuts'][0]['x']=1e-12
            through=request(NAMES[3]);through['cuts'][0]['cutDepthMm']=through['profile']['thickness']
            thin_circle=request();thin_circle['cuts']=[thin_circle['cuts'][0]];thin_circle['cuts'][0]['cutDepthMm']=thin_circle['profile']['thickness']-1e-8
            thin_rectangle=request();thin_rectangle['cuts']=[thin_rectangle['cuts'][2]];thin_rectangle['cuts'][0]['cutDepthMm']=thin_rectangle['profile']['thickness']-1e-8
            for index,q in enumerate((outside,crossed,offset,through,thin_circle,thin_rectangle)):
                # Bypass Python admission to exercise independent C++ geometry gates.
                wire=folder/('bad'+str(index)+'.txt');report=folder/('bad'+str(index)+'.json');step=folder/('bad'+str(index)+'.step')
                wire.write_text(canonical_analytic_request(q))
                run=subprocess.run([str(worker),str(wire),str(report),str(step)],capture_output=True,timeout=30)
                self.assertNotEqual(run.returncode,0);self.assertFalse(step.exists())

if __name__=='__main__':unittest.main()
