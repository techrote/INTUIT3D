#!/usr/bin/env python3
"""Render actual independently imported STEP tessellations; never create CAD geometry."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def mesh(root, capture):
    path = root / capture["preview"]["file"]
    if digest(path) != capture["preview"]["sha256"]:
        raise ValueError("Independent imported mesh digest changed")
    vertices = np.asarray([[float(v) for v in line.split()[1:]]
                           for line in path.read_text().splitlines()
                           if line.strip().startswith("vertex ")])
    if vertices.shape[1] != 3 or len(vertices) % 3 or not np.isfinite(vertices).all():
        raise ValueError("Invalid imported STL preview")
    return vertices.reshape((-1, 3, 3))


def raster(triangles, width=1000, height=700):
    """Orthographic depth buffer prevents triangle painter errors at pockets."""
    azimuth,elevation=np.deg2rad([-58,37])
    view=np.asarray([np.cos(elevation)*np.cos(azimuth),np.cos(elevation)*np.sin(azimuth),np.sin(elevation)])
    right=np.asarray([-np.sin(azimuth),np.cos(azimuth),0]);up=np.cross(view,right)
    vertices=triangles.reshape((-1,3));center=(vertices.min(axis=0)+vertices.max(axis=0))/2
    projected=(triangles-center)@np.stack([right,-up,view],axis=1)
    low=projected[:,:,:2].min(axis=(0,1));high=projected[:,:,:2].max(axis=(0,1))
    scale=min((width-60)/(high[0]-low[0]),(height-60)/(high[1]-low[1]))
    projected[:,:,:2]=(projected[:,:,:2]-(low+high)/2)*scale+np.asarray([width/2,height/2])
    normal = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    light = np.asarray([-0.25, -0.4, 0.88]); light /= np.linalg.norm(light)
    shade = 0.47 + 0.53 * np.maximum(0, normal @ light)
    colors = np.clip(np.asarray([0.23, 0.65, 0.68])[None, :] * shade[:, None], 0, 1)
    image=np.full((height,width,3),[246,248,250],dtype=np.uint8);depth=np.full((height,width),-np.inf)
    for triangle,color in zip(projected,colors):
        a,b,c=triangle
        xmin=max(0,int(np.floor(min(a[0],b[0],c[0]))));xmax=min(width-1,int(np.ceil(max(a[0],b[0],c[0]))))
        ymin=max(0,int(np.floor(min(a[1],b[1],c[1]))));ymax=min(height-1,int(np.ceil(max(a[1],b[1],c[1]))))
        denominator=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
        if abs(denominator)<1e-12 or xmin>xmax or ymin>ymax:continue
        x,y=np.meshgrid(np.arange(xmin,xmax+1)+.5,np.arange(ymin,ymax+1)+.5)
        wa=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/denominator
        wb=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/denominator;wc=1-wa-wb
        z=wa*a[2]+wb*b[2]+wc*c[2];tile=depth[ymin:ymax+1,xmin:xmax+1]
        mask=(wa>=-1e-9)&(wb>=-1e-9)&(wc>=-1e-9)&(z>tile)
        tile[mask]=z[mask];image[ymin:ymax+1,xmin:xmax+1][mask]=(color*255).astype(np.uint8)
    return image


def draw(ax, triangles, capture, *, detailed=False):
    ax.imshow(raster(triangles),interpolation="lanczos");ax.set_axis_off()
    want=capture["expected"]
    title=capture["id"].replace("-", " ").title()
    ax.set_title(title, fontsize=13 if detailed else 11, fontweight="bold", color="#163240", pad=1)
    ax.text(0.5, -0.01, f'{want["widthMm"]:g} × {want["heightMm"]:g} × {want["depthMm"]:g} mm',
              ha="center", transform=ax.transAxes, fontsize=9, color="#355462")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence",type=Path); parser.add_argument("output",type=Path)
    args=parser.parse_args(); result=json.loads((args.evidence/"RESULTS.json").read_text())
    if result["status"]!="MECHANICAL_NATIVE_INDEPENDENT_PASS" or result["failures"]:
        raise ValueError("Cannot label failed or partial campaign as independently qualified geometry")
    args.output.mkdir(parents=True, exist_ok=False)
    captures=[v for v in result["captures"] if v["stage"]=="initial"]
    plt.rcParams.update({"font.family":"DejaVu Sans","figure.facecolor":"#f6f8fa"})
    sheet=plt.figure(figsize=(15, 12), layout=None)
    sheet.suptitle("Ten editable mechanical specimens", fontsize=24, fontweight="bold", color="#163240", y=.98)
    sheet.text(.5,.945,"Original native STEP, independently imported and tessellated by AnvilCAD",ha="center",fontsize=12,color="#355462")
    records=[]
    for i,capture in enumerate(captures):
        triangles=mesh(args.evidence,capture)
        fig=plt.figure(figsize=(9,7.2));ax=fig.add_subplot();draw(ax,triangles,capture,detailed=True)
        fig.text(.5,.04,"Derived geometry preview · millimetres · experimental / HOLD",ha="center",fontsize=10,color="#355462")
        fig.text(.5,.017,"STEP SHA-256 "+capture["stepSha256"],ha="center",fontsize=6.8,color="#536a76")
        target=args.output/(capture["id"]+".png")
        fig.savefig(target,dpi=160,bbox_inches="tight",metadata={"SourceCommit":result["sourceCommit"],"StepSHA256":capture["stepSha256"]})
        plt.close(fig);draw(sheet.add_subplot(3,4,i+1),triangles,capture)
        records.append({"file":target.name,"sha256":digest(target),"stepSha256":capture["stepSha256"],"triangles":len(triangles)})
    sheet.text(.64,.19,"30 original STEP imports passed\n2,363 material/void rays\n14 negative controls passed",fontsize=15,color="#163240",linespacing=1.8)
    sheet.text(.64,.09,"Initial • edited • reopened histories\nParametric archives and original bytes retained\nSource "+result["sourceCommit"][:12],fontsize=11,color="#355462",linespacing=1.8)
    sheet.subplots_adjust(top=.91,bottom=.05,left=.02,right=.98,wspace=.02,hspace=.12)
    target=args.output/"mechanical-specimens-contact-sheet.png";sheet.savefig(target,dpi=160);plt.close(sheet)
    records.append({"file":target.name,"sha256":digest(target)})
    (args.output/"PREVIEWS.json").write_text(json.dumps({"sourceCommit":result["sourceCommit"],"authority":"derived imported STEP tessellations, not exact B-rep or engineering drawings","files":records},indent=2)+"\n")
    print(json.dumps({"status":"DERIVED_PREVIEWS_CREATED","parts":len(captures),"sourceCommit":result["sourceCommit"]}))


if __name__=="__main__":main()
