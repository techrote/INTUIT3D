// Additive analytic-profile v7. Every result is constructed by pinned OCCT.
// Outer lines/arcs/circle and circular voids are preserved as exact curves.
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepBndLib.hxx>
#include <Bnd_Box.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Circ.hxx>
#include <gp_Pnt2d.hxx>
#include <set>

namespace { namespace analytic_v7 {
constexpr double contact_uncertainty=1e-6; // refusal only; never fuzzy/healing
const double pi=std::acos(-1.0),tau=2*pi;
struct Curve { std::string id;char kind='L';Point start{},end{},center{};double radius=0,angle=0,sweep=0; };
struct Void { std::string id;double x=0,y=0,r=0; };
struct Intent {
 std::string request_id,body_id,profile_id;long long revision=0;bool export_step=false;double thickness=0;
 std::vector<Curve> curves;std::vector<Void> holes;std::vector<RectCut> cuts;
 double area=0,perimeter=0,xmin=0,xmax=0,ymin=0,ymax=0;
};
void require(bool condition,const std::string& msg){if(!condition)throw std::runtime_error("analytic v7: "+msg);}
bool finite(double x){return std::isfinite(x)&&std::abs(x)<=1e6;}
bool dimension(double x){return finite(x)&&x>=1e-6;}
double distance(const Point& a,const Point& b){return std::hypot(a.x-b.x,a.y-b.y);}
bool valid_point(const Point& p){return finite(p.x)&&finite(p.y);}
double norm(double x){return std::fmod(std::fmod(x,tau)+tau,tau);}
bool on_arc(const Curve& c,const Point& p){
 if(c.kind=='C')return true;
 const double a=std::atan2(p.y-c.center.y,p.x-c.center.x);
 return norm(c.sweep>0?a-c.angle:c.angle-a)<=std::abs(c.sweep)+contact_uncertainty/c.radius||distance(p,c.start)<=contact_uncertainty;
}
void bounds(Intent& q,const Point& p,bool first=false){
 if(first){q.xmin=q.xmax=p.x;q.ymin=q.ymax=p.y;return;}
 q.xmin=std::min(q.xmin,p.x);q.xmax=std::max(q.xmax,p.x);
 q.ymin=std::min(q.ymin,p.y);q.ymax=std::max(q.ymax,p.y);
}
bool separate(const RectCut& a,const RectCut& b){
 if(a.circular&&b.circular)return std::hypot(a.x-b.x,a.y-b.y)>a.width+b.width+contact_uncertainty;
 if(!a.circular&&!b.circular)return std::abs(a.x-b.x)>(a.width+b.width)/2+contact_uncertainty||std::abs(a.y-b.y)>(a.depth+b.depth)/2+contact_uncertainty;
 const auto& c=a.circular?a:b;const auto& r=a.circular?b:a;
 return std::hypot(std::max(0.0,std::abs(c.x-r.x)-r.width/2),std::max(0.0,std::abs(c.y-r.y)-r.depth/2))>c.width+contact_uncertainty;
}
// The only admitted overlap is an exact concentric blind enlargement of an
// existing profile void. All offset, partial and through overlaps stay refused.
const Void* enclosed_void(const Intent& q,const RectCut& cut){
 if(!cut.circular||q.thickness-cut.cut_depth<contact_uncertainty)return nullptr;
 for(const auto& h:q.holes)
  if(h.x==cut.x&&h.y==cut.y&&cut.width>h.r+contact_uncertainty)return &h;
 return nullptr;
}
Intent read(const std::filesystem::path& path){
 std::ifstream in(path);Intent q;std::string magic;int export_flag=-1,curve_count=-1,hole_count=-1,cut_count=-1;
 require(bool(in>>magic>>q.request_id>>q.body_id>>q.revision>>export_flag>>q.profile_id>>q.thickness>>curve_count>>hole_count>>cut_count),"truncated request");
 require(magic=="INTUIT3D_OCCT8_ANALYTIC_PROFILE_V7"&&id_ok(q.request_id)&&id_ok(q.body_id)&&id_ok(q.profile_id)&&q.profile_id!=q.body_id&&q.revision>=0&&q.revision<9007199254740992LL&&(export_flag==0||export_flag==1)&&dimension(q.thickness),"invalid header");
 require(curve_count>=1&&curve_count<=64&&hole_count>=0&&hole_count<=64&&cut_count>=0&&cut_count<=16,"request budget");q.export_step=export_flag==1;
 std::set<std::string> curve_ids,semantic_ids{q.body_id,q.profile_id};
 for(int i=0;i<curve_count;++i){
  Curve c;require(bool(in>>c.id>>c.kind)&&id_ok(c.id)&&curve_ids.insert(c.id).second,"curve identity");
  if(c.kind=='C'){
   require(curve_count==1&&bool(in>>c.center.x>>c.center.y>>c.radius)&&valid_point(c.center)&&dimension(c.radius),"whole circle");
   q.area=pi*c.radius*c.radius;q.perimeter=tau*c.radius;
   bounds(q,{c.center.x-c.radius,c.center.y-c.radius},true);bounds(q,{c.center.x+c.radius,c.center.y+c.radius});
  }else{
   require((c.kind=='L'||c.kind=='A')&&curve_count>=2&&bool(in>>c.start.x>>c.start.y>>c.end.x>>c.end.y)&&valid_point(c.start)&&valid_point(c.end)&&distance(c.start,c.end)>=contact_uncertainty,"line/arc endpoints");
   bounds(q,c.start,i==0);bounds(q,c.end);
   if(c.kind=='L'){
    q.area+=(c.start.x*c.end.y-c.end.x*c.start.y)/2;q.perimeter+=distance(c.start,c.end);
   }else{
    require(bool(in>>c.center.x>>c.center.y>>c.radius>>c.angle>>c.sweep)&&valid_point(c.center)&&dimension(c.radius)&&finite(c.angle)&&finite(c.sweep)&&std::abs(c.sweep)>=contact_uncertainty&&std::abs(c.sweep)<tau-1e-8,"arc circle/sweep");
    require(distance(c.start,{c.center.x+c.radius*std::cos(c.angle),c.center.y+c.radius*std::sin(c.angle)})<=1e-8&&distance(c.end,{c.center.x+c.radius*std::cos(c.angle+c.sweep),c.center.y+c.radius*std::sin(c.angle+c.sweep)})<=1e-8,"arc endpoint disagreement");
    q.area+=(c.center.x*(c.end.y-c.start.y)-c.center.y*(c.end.x-c.start.x)+c.radius*c.radius*c.sweep)/2;q.perimeter+=c.radius*std::abs(c.sweep);
    for(double a:{0.0,pi/2,pi,3*pi/2}){Point p{c.center.x+c.radius*std::cos(a),c.center.y+c.radius*std::sin(a)};if(on_arc(c,p))bounds(q,p);}
   }
  }
  q.curves.push_back(c);
 }
 require(q.area>contact_uncertainty,"nonpositive CCW area");
 if(curve_count>1)for(int i=0;i<curve_count;++i)require(distance(q.curves[i].end,q.curves[(i+1)%curve_count].start)<=1e-8,"disconnected boundary");
 std::vector<RectCut> footprints;
 for(int i=0;i<hole_count;++i){
  Void h;require(bool(in>>h.id>>h.x>>h.y>>h.r)&&id_ok(h.id)&&semantic_ids.insert(h.id).second&&finite(h.x)&&finite(h.y)&&dimension(h.r),"hole identity/coordinates");
  RectCut c;c.id=h.id;c.circular=true;c.x=h.x;c.y=h.y;c.width=h.r;
  for(const auto& previous:footprints) { require(separate(previous,c),"holes touch or intersect"); }
  footprints.push_back(c);q.holes.push_back(h);
 }
 for(int i=0;i<cut_count;++i){
  RectCut c;char kind=0;require(bool(in>>c.id>>kind>>c.x>>c.y>>c.width>>c.depth>>c.cut_depth)&&id_ok(c.id)&&semantic_ids.insert(c.id).second&&(kind=='C'||kind=='R'),"cut header/identity");c.circular=kind=='C';
  require(finite(c.x)&&finite(c.y)&&dimension(c.width)&&dimension(c.cut_depth)&&c.cut_depth<=q.thickness&&(c.circular?c.depth==0:dimension(c.depth)),"cut dimensions");
  const double floor=q.thickness-c.cut_depth;
  require(floor==0||floor>=contact_uncertainty,"blind cut leaves less than 0.000001 mm of material; explicit through cut or thicker floor required");
  const auto* enclosed=enclosed_void(q,c);
  for(const auto& previous:footprints) { require((enclosed&&previous.id==enclosed->id)||separate(previous,c),"cut intersects/touches prior material removal"); }
  footprints.push_back(c);q.cuts.push_back(c);
 }
 double material_area=q.area;for(const auto& h:q.holes)material_area-=pi*h.r*h.r;require(material_area>contact_uncertainty,"nonpositive material area");
 std::string extra;require(!(in>>extra),"trailing canonical data");return q;
}
TopoDS_Wire circle_wire(double x,double y,double r){
 const gp_Circ circle(gp_Ax2(gp_Pnt(x,y,0),gp_Dir(0,0,1)),r);
 BRepBuilderAPI_MakeEdge edge(circle);require(edge.IsDone(),"circle edge");BRepBuilderAPI_MakeWire wire(edge.Edge());require(wire.IsDone(),"circle wire");return wire.Wire();
}
TopoDS_Wire outer_wire(const Intent& q){
 BRepBuilderAPI_MakeWire wire;
 for(const auto& c:q.curves){
  if(c.kind=='C')return circle_wire(c.center.x,c.center.y,c.radius);
  if(c.kind=='L'){
   BRepBuilderAPI_MakeEdge edge(gp_Pnt(c.start.x,c.start.y,0),gp_Pnt(c.end.x,c.end.y,0));require(edge.IsDone(),"line edge");wire.Add(edge.Edge());
  }else{
   const gp_Circ circle(gp_Ax2(gp_Pnt(c.center.x,c.center.y,0),gp_Dir(0,0,1)),c.radius);
   BRepBuilderAPI_MakeEdge edge(circle,c.sweep>0?c.angle:c.angle+c.sweep,c.sweep>0?c.angle+c.sweep:c.angle);
   require(edge.IsDone(),"arc edge");auto e=edge.Edge();if(c.sweep<0)e.Reverse();wire.Add(e);
  }
  require(wire.IsDone(),"disconnected native wire");
 }
 return wire.Wire();
}
TopoDS_Wire footprint_wire(const RectCut& c){
 if(c.circular)return circle_wire(c.x,c.y,c.width);
 BRepBuilderAPI_MakePolygon p;for(const auto& a:std::vector<Point>{{c.x-c.width/2,c.y-c.depth/2},{c.x+c.width/2,c.y-c.depth/2},{c.x+c.width/2,c.y+c.depth/2},{c.x-c.width/2,c.y+c.depth/2}})p.Add(gp_Pnt(a.x,a.y,0));p.Close();require(p.IsDone(),"cut footprint wire");return p.Wire();
}
void contained(const TopoDS_Face& face,const TopoDS_Wire& wire,double x,double y){
 BRepClass_FaceClassifier classifier(face,gp_Pnt(x,y,0),contact_uncertainty);require(classifier.State()==TopAbs_IN,"cutter/void centre not strictly inside material");
 for(TopExp_Explorer ex(face,TopAbs_WIRE);ex.More();ex.Next()){
  BRepExtrema_DistShapeShape distance(wire,ex.Current());distance.Perform();
  require(distance.IsDone()&&distance.Value()>contact_uncertainty,"cutter/void touches or crosses material boundary");
 }
}
TopoDS_Shape construct(const Intent& q){
 const auto outer=outer_wire(q);BRepBuilderAPI_MakeFace builder(outer,true);require(builder.IsDone(),"outer face");
 const auto base=builder.Face();require(BRepCheck_Analyzer(base,true).IsValid(),"invalid outer face");
 GProp_GProps ap;BRepGProp::SurfaceProperties(base,ap);require(near(ap.Mass(),q.area),"outer wire self-intersection or signed area disagreement");
 for(const auto& h:q.holes){auto wire=circle_wire(h.x,h.y,h.r);contained(base,wire,h.x,h.y);wire.Reverse();builder.Add(wire);}
 builder.Build();require(builder.IsDone()&&BRepCheck_Analyzer(builder.Face(),true).IsValid(),"invalid face with internal voids");
 const auto face=builder.Face();
 // MakeFace.Add shares its face TShape; retain an independently built outer
 // face for counterbore containment so the centre is not classified in a void.
 BRepBuilderAPI_MakeFace outer_containment(outer,true);
 require(outer_containment.IsDone(),"counterbore outer containment face");
 for(const auto& c:q.cuts)contained(enclosed_void(q,c)?outer_containment.Face():face,footprint_wire(c),c.x,c.y);
 BRepPrimAPI_MakePrism prism(face,gp_Vec(0,0,q.thickness),false,true);require(prism.IsDone(),"extrusion");TopoDS_Shape result=prism.Shape();
 for(const auto& c:q.cuts){
  const auto tool=c.circular?BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(c.x,c.y,q.thickness-c.cut_depth),gp_Dir(0,0,1)),c.width,c.cut_depth).Shape():BRepPrimAPI_MakeBox(gp_Pnt(c.x-c.width/2,c.y-c.depth/2,q.thickness-c.cut_depth),c.width,c.depth,c.cut_depth).Shape();
  BRepAlgoAPI_Cut cut(result,tool);cut.SetFuzzyValue(0.0);cut.SetRunParallel(false);cut.Build();require(cut.IsDone()&&!cut.HasErrors()&&!cut.Shape().IsNull(),"Boolean cut failed");result=cut.Shape();
 }
 return result;
}
struct Physical { Metrics metrics;double xmin=0,xmax=0,ymin=0,ymax=0,zmin=0,zmax=0; };
Physical measure(const TopoDS_Shape& shape){
 Physical p;p.metrics=inspect(shape);Bnd_Box box;BRepBndLib::AddOptimal(shape,box,false,false);require(!box.IsVoid()&&!box.IsOpen(),"unbounded shape");box.Get(p.xmin,p.ymin,p.zmin,p.xmax,p.ymax,p.zmax);return p;
}
void validate(const Intent& q,const Physical& p){
 const auto& m=p.metrics;double area=q.area,perimeter=q.perimeter;int faces=static_cast<int>(q.curves.size())+2+static_cast<int>(q.holes.size());std::vector<Hole> cylinders;
 for(const auto& c:q.curves)if(c.kind!='L')cylinders.push_back({c.center.x,c.center.y,c.radius});
 for(const auto& h:q.holes){area-=pi*h.r*h.r;perimeter+=tau*h.r;cylinders.push_back({h.x,h.y,h.r});}
 double volume=area*q.thickness,surface=2*area+perimeter*q.thickness;
 for(const auto& c:q.cuts){const auto* enclosed=enclosed_void(q,c);const double inner=enclosed?enclosed->r:0;const double footprint=c.circular?pi*(c.width*c.width-inner*inner):c.width*c.depth;const double wall=c.circular?tau*(c.width-inner):2*(c.width+c.depth);volume-=footprint*c.cut_depth;surface+=wall*c.cut_depth;if(c.cut_depth==q.thickness)surface-=2*footprint;faces+=(c.circular?1:4)+(c.cut_depth==q.thickness?0:1);if(c.circular)cylinders.push_back({c.x,c.y,c.width});}
 require(m.valid&&m.solids==1&&m.shells==1&&m.faces==faces&&near(m.volume,volume)&&near(m.area,surface),"physical topology/mass differs from semantic intent");
 require(near(p.xmin,q.xmin)&&near(p.xmax,q.xmax)&&near(p.ymin,q.ymin)&&near(p.ymax,q.ymax)&&near(p.zmin,0)&&near(p.zmax,q.thickness),"physical bounds differ from semantic intent");
 std::sort(cylinders.begin(),cylinders.end(),[](const Hole& a,const Hole& b){return std::tie(a.x,a.y,a.r)<std::tie(b.x,b.y,b.r);});require(cylinders.size()==m.holes.size(),"cylindrical wall count differs");
 for(std::size_t i=0;i<cylinders.size();++i){const auto& a=cylinders[i];const auto& b=m.holes[i];require(near(a.x,b.x)&&near(a.y,b.y)&&near(a.r,b.r)&&near(std::abs(m.axes[i]),1),"cylindrical wall displaced");}
}
std::string json(const Physical& p){
 const auto& m=p.metrics;std::ostringstream s;s<<std::setprecision(17)<<"{\"valid\":"<<(m.valid?"true":"false")<<",\"solidCount\":"<<m.solids<<",\"shellCount\":"<<m.shells<<",\"faceCount\":"<<m.faces<<",\"volumeMm3\":"<<m.volume<<",\"surfaceAreaMm2\":"<<m.area<<",\"boundsMm\":{\"xmin\":"<<p.xmin<<",\"xmax\":"<<p.xmax<<",\"ymin\":"<<p.ymin<<",\"ymax\":"<<p.ymax<<",\"zmin\":"<<p.zmin<<",\"zmax\":"<<p.zmax<<"},\"cylindricalWalls\":[";
 for(std::size_t i=0;i<m.holes.size();++i){if(i)s<<',';s<<"{\"x\":"<<m.holes[i].x<<",\"y\":"<<m.holes[i].y<<",\"radius\":"<<m.holes[i].r<<",\"axisZ\":"<<m.axes[i]<<'}';}
 return s.str()+"]}";
}
int execute(const char* input,const char* output,const char* step_path){
 const auto q=read(std::filesystem::u8path(input));const auto shape=construct(q);const auto source=measure(shape);validate(q,source);Physical readback;
 if(q.export_step){
  DESTEP_Parameters params;params.WriteUnit=UnitsMethods_LengthUnit_Millimeter;STEPControl_Writer writer;
  require(writer.Transfer(shape,STEPControl_ManifoldSolidBrep,params,true)==IFSelect_RetDone&&writer.Write(step_path)==IFSelect_RetDone,"STEP export");
  STEPControl_Reader reader;require(reader.ReadFile(step_path)==IFSelect_RetDone&&reader.TransferRoots()==1,"STEP readback");readback=measure(reader.OneShape());validate(q,readback);
 }
 std::ostringstream report;report<<"{\"protocol\":\"intuit3d/kernel/analytic-profile-v7\",\"requestId\":\""<<q.request_id<<"\",\"featureId\":\""<<q.body_id<<"\",\"revision\":"<<q.revision<<",\"backend\":\"OCCT-cxx-8.0.1\",\"occtVersion\":\"8.0.1\",\"status\":\"validated_exact\",\"units\":\"mm\",\"source\":"<<json(source)<<",\"stepReadback\":"<<(q.export_step?json(readback):"null")<<",\"stepWritten\":"<<(q.export_step?"true":"false")<<'}';
 const auto destination=std::filesystem::u8path(output);auto pending=destination;pending+=".pending";std::ofstream file(pending,std::ios::binary|std::ios::trunc);require(bool(file<<report.str()),"report write");file.close();require(bool(file),"report flush");std::filesystem::rename(pending,destination);return 0;
}
} }
