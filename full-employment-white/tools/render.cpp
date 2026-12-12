// Offline miniature costume and prop renderer. No external model or texture data.
// Run this file offline in a scratch directory, then copy the five WebPs to the new version.
// c++ -O3 -std=c++17 render.cpp -I$(brew --prefix webp)/include -L$(brew --prefix webp)/lib -lwebp -o render && ./render
#include <webp/encode.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>
#include <thread>
#include <cstdio>
#include <cstdlib>
using namespace std;

constexpr double tau = 6.283185307;
// 24 directions from +X toward +Y by 8 poses, 56 pixels/m, floor anchor (84,92).
constexpr int M=256;
struct V {
    double x=0,y=0,z=0;
    V operator+(V p)const{return {x+p.x,y+p.y,z+p.z};}
    V operator-(V p)const{return {x-p.x,y-p.y,z-p.z};}
    V operator*(double s)const{return {x*s,y*s,z*s};}
    double dot(V p)const{return x*p.x+y*p.y+z*p.z;}
    V cross(V p)const{return {y*p.z-z*p.y,z*p.x-x*p.z,x*p.y-y*p.x};}
    double len()const{return sqrt(dot(*this));}
    V unit()const{return *this*(1/max(1e-12,len()));}
};
constexpr V X{1}, Y{0,1}, Z{0,0,1};
struct Vertex {V p,n; double shade;};
struct Face {int a,b,c;};
struct Ring {double t,w,d;};

struct Model {
    vector<Vertex> pts;
    vector<Face> faces;
    // Joined rings of cloth. Normals are derived from displaced surfaces.
    void loft(V a,V b,V axis,vector<Ring> rings,double shade,double fold=0,int seg=20) {
        V k=(b-a).unit(),v=k.cross(axis).unit(),u=v.cross(k);
        int base=pts.size();
        auto idx=[=](int i,int j){return base+i*seg+(j+seg)%seg;};
        for (auto [t,w,d]:rings) for(int j=0;j<seg;j++) {
            double f=tau*j/seg;
            double q=f*2+t*9+cos(f+1);
            double r=1+fold*(.023*cos(f*6+t*2)+.04*cos(q+t*21)+.012*sin(f*5-t*3));
            double dt=fold*.011*min(1.,w/.069)*(cos(f*3+t*8)+sin(f+2*t));
            V p=a+(b-a)*t+(u*(w*cos(f))+v*(d*sin(f)))*r+k*dt;
            pts.push_back({p,{},shade});
        }
        int end=(int)rings.size()-1;
        for(int i=0;i<=end;i++) for(int j=0;j<seg;j++){
            int h=idx(i,j),bn=idx(i,j+1);
            V df=pts[bn].p-pts[idx(i,j-1)].p;
            V dt=pts[idx(min(end,i+1),j)].p-pts[idx(max(0,i-1),j)].p;
            pts[h].n=df.cross(dt).unit();
            if(i<end) {
                faces.push_back({h,bn,h+seg});
                faces.push_back({h+seg,bn,bn+seg});
            }
        }
    }
    void ball(V o,V r,double shade,V up=Z,V axis=X,double rough=0) {
        vector<Ring> rings;
        for(int i=0;i<=12;i++){
            double t=(i+.005)*tau/(2*12.01);
            rings.push_back({-cos(t),sin(t)*r.x,sin(t)*r.y});
        }
        loft(o,o+up*r.z,axis,rings,shade,rough,16);
    }
    void cylinder(V a,V b,double r,double shade){
        V n=(a-b).unit();
        loft(a,b,abs(n.z)>.8?X:Z,{
            {0,.0001,.0001}, {0,r*.86,r*.86}, {.02,r,r}, {.98,r,r},
            {1,r*.86,r*.86}, {1,.0001,.0001}
        },shade,0,12);
    }
    void box(V o,V r,double shade) {
        for (int i=0;i<6;i++){
            V axes[]={X,Y,Z};
            V d=axes[i%3]*(i<3?1:-1),u=axes[(i+1)%3],v=d.cross(u);
            int start=pts.size();
            for(int j=0;j<4;j++){
                V n=d+u*(j&1?1:-1)+v*(j&2?1:-1);
                pts.push_back({o+V{n.x*r.x,n.y*r.y,n.z*r.z},d,shade});
            }
            faces.push_back({start,start+1,start+2});
            faces.push_back({start+1,start+2,start+3});
        }
    }
    // Two bone bend, constrained to a preferred knee or elbow plane.
    V bend(V a,V b,V hint,double upper,double lower) {
        V h=b-a,d=h.unit();
        double l=h.len(),t=.5*(l+(upper*upper-lower*lower)/l);
        return a+d*t+(hint-d*d.dot(hint)).unit()*sqrt(max(.001,upper*upper-t*t));
    }
    void shoe(V ankle,double tilt) {
        V up=Z*cos(tilt)+X*sin(tilt),f=Y.cross(up);
        ball(ankle+f*.055-up*.034,{.146,.059,.054},48,up,f);
        ball(ankle+f*.055-up*.066,{.147,.060,.022},17,up,f);
        ball(ankle+f*.005,{.089,.057,.071},42,up,f);
        for(int i=1;i<4;i++){
            V p=ankle+f*(.052+i*.017)+up*(.051-i*.012);
            cylinder(p-Y*.027-f*.009,p+Y*.027+f*.009,.004,102);
            cylinder(p-Y*.027+f*.009,p+Y*.027-f*.009,.004,88);
        }
    }
    void leg(V hip,V knee,V ankle) {
        loft(hip,knee,Y,{
            {-.15,.0001,.0001}, {-.1,.105,.095}, {.05,.116,.137}, {.25,.113,.118},
            {.44,.104,.108}, {.76,.086,.089}, {.8,.091,.1}, {.87,.087,.085},
            {1,.088,.094}, {1.11,.068,.071}, {1.18,.0001,.0001}
        },251,.8);
        loft(knee,ankle,Y,{
            {-.14,.0001,.0001}, {-.08,.071,.081}, {0,.089,.09}, {.12,.08,.092},
            {.17,.089,.091}, {.23,.078,.084}, {.44,.088,.096}, {.66,.071,.077},
            {.74,.076,.083}, {.81,.067,.068}, {.86,.081,.077}, {.91,.061,.06},
            {1,.062,.06}, {1.01,.0001,.0001}
        },248,.95);
        // Outer seams and trouser creases.
        V outer=Y*(hip.y>0?1:-1),mid=hip+(knee-hip)*.32;
        cylinder(hip+outer*.113,mid+outer*.111,.004,208);
        cylinder(mid+outer*.111,knee+outer*.086,.004,208);
        V seam=knee+(ankle-knee)*.44;
        cylinder(knee+outer*.087,seam+outer*.088,.004,200);
        cylinder(seam+outer*.088,ankle+outer*.062,.004,200);
        V d=ankle-knee;
        cylinder(ankle-d*.08,ankle,.064,237);
    }
    void arm(V shoulder,V hand,int s,double skin){
        V elbow=bend(shoulder,hand,V{-.6,s*.45,-1},.305,.343);
        loft(shoulder,elbow,Y,{
            {-.3,.0001,.0001}, {-.283,.035,.036}, {-.21,.066,.065}, {-.1,.081,.082},
            {.09,.085,.088}, {.2,.088,.078}, {.53,.074,.073}, {.56,.08,.081},
            {.66,.066,.069}, {.72,.075,.071}, {.82,.066,.069}, {.95,.066,.066},
            {1.11,.058,.054}, {1.19,.0001,.0001}
        },255,.7);
        V d=hand-elbow;
        loft(elbow,hand,Y,{
            {-.13,.0001,.0001}, {-.04,.062,.061}, {.1,.066,.064}, {.16,.078,.077},
            {.22,.061,.064}, {.26,.069,.066}, {.37,.06,.064}, {.51,.055,.057},
            {.55,.064,.065}, {.68,.051,.052}, {.72,.054,.053}, {.8,.045,.045},
            {.81,.0001,.0001}
        },251,.85);
        cylinder(hand-d*.29,hand-d*.16,.046,240);
        cylinder(hand-d*.172,hand-d*.166,.047,181);
        cylinder(hand-d*.18,hand,.033,skin);
        ball(hand,{.043,.041,.054},skin,d.unit(),Y);
        ball(hand-Y*(s*.035)+Z*.018,{.029,.021,.03},skin);
    }
    void head(V base,double angle,int type,double skin) {
        V n=Z*cos(angle)+X*sin(angle),f=Y.cross(n),o=base+n*.176;
        cylinder(base-Z*.04,o,.065,skin);
        cylinder(base-n*.035,base+n*.067,.092,243);
        cylinder(base+n*.02,base+n*.065,.103,255);
        ball(o,{.107,.093,.127},skin,n);
        ball(o+f*.04-n*.052,{.078,.078,.082},skin,n);
        ball(o+f*.111-n*.038,{.024,.018,.036},skin,n);
        for(int s:{-1,1}) {
            ball(o+Y*(s*.089)-n*.03,{.022,.014,.034},skin,n);
            ball(o+Y*(s*.042)+f*.099-n*.009,{.011,.023,.008},49,n);
            ball(o+Y*(s*.042)+f*.093-n*.026,{.012,.012,.005},52,n);
        }
        ball(o+f*.11-n*.084,{.004,.025,.004},83,n);
        bool bun=type==1 || type==2;
        double hair=type==3?82:34;
        ball(o-f*.028+n*.05,{.119,.105,.118},hair,n,X,.7);
        ball(o-f*.067+n*.008,{.071,.092,.113},hair,n,X,.5);
        if(bun){
            ball(o-f*.114+n*.094,{.075,.072,.077},hair,n,X,.7);
            ball(o-f*.154+n*.142,{.071,.071,.078},hair,n,X,.8);
        } else {
            for(int i=0;i<63;i++) {
                double a=2.399963*i,h=(i+.5)/63,r=sqrt(1-h*h);
                V offset=f*(.099*r*cos(a)-.028)+n*(.098*h+.05)+Y*(.086*r*sin(a));
                V sweep=(n*(.12+.14*sin(a))+f*.52+Y*.43).unit();
                ball(o+offset,{.019,.02,.034},hair-4+7*sin(6*a),sweep,X,.36);
            }
        }
    }
    // Two sweepers, a kneeling scrubber and a standing rotary buffer operator.
    Model(int phase,int type) {
        double t=phase*tau/8;
        bool kneel=type==2,buffer=type==3;
        double lean=(kneel?.91:buffer?.29:.42)+.04*cos(2*t);
        V up=Z*cos(lean)+X*sin(lean),f=Y.cross(up);
        V hip=kneel ? V{-.064,0,.431}:V{-.024,.027*sin(t),.879-.023*cos(2*t)};
        V top=hip+up*.545;
        double skin=type==1?151:type==2?211:192;
        for(int s:{1,-1}){
            V at=hip+Y*(s*.099);
            if(kneel){
                V knee{.157,s*.16,.101},ankle{-.254,s*.164,.220};
                shoe(ankle,1.39);
                leg(at,knee,ankle);
            } else {
                int p=(phase+(s<0?4:0))%8;
                double r=p*tau/8;
                double x=p<5?.28-p*.14:-.28*cos(r);
                double lift=max(0.,-sin(r));
                V ankle{x,.115*s,.089+.127*lift};
                shoe(ankle,.6*lift*lift);
                leg(at,bend(at,ankle,{1,.12*s,0},.413,.406),ankle);
            }
        }
        ball(hip-up*.012,{.155,.206,.156},246,up);
        loft(hip,top,X,{
            {-.1,.115,.166}, {-.08,.148,.202}, {.01,.148,.209}, {.06,.152,.217},
            {.11,.14,.201}, {.19,.155,.212}, {.23,.141,.203}, {.36,.152,.213},
            {.5,.143,.203}, {.69,.155,.214}, {.8,.147,.218}, {.9,.129,.226},
            {.98,.106,.216}, {1.06,.081,.168}, {1.09,.0001,.0001}
        },253,.72,32);
        // Work jacket hem, shoulder yoke, upper back stitch and side pockets.
        loft(hip,top,X,{{.005,.147,.202},{.015,.152,.211},{.05,.156,.218},{.074,.153,.214}},236,.5);
        auto crossSeam=[&](double t,double width,double depth,double extent,double radius,double gray){
            for(int i=-8;i<8;i++){
                auto point=[&](double k){
                    double a=k*extent/8;
                    return hip+up*(t*.545)-f*(depth*cos(a))+Y*(width*sin(a));
                };
                cylinder(point(i),point(i+1),radius,gray);
            }
        };
        crossSeam(.77,.217,.151,1.25,.0035,216);
        crossSeam(.036,.215,.154,1.6,.003,194);
        for(int side:{-1,1}) {
            V sidePocket=hip+Y*(side*.211)+up*.205;
            cylinder(sidePocket-f*.055,sidePocket+f*.052-up*.048,.007,211);
        }
        head(top,lean+.49+.07*sin(t),type,skin);
        V grip1,grip2;
        if(!kneel && !buffer){
            V p{1.08+.06*cos(2*t),.023*cos(t),0};
            box(p+Z*.016,{.067,.52,.014},59);
            box(p+Z*.055,{.074,.52,.028},253);
            box(p+Z*.084,{.031,.49,.003},226);
            box(p+Z*.097,{.041,.058,.022},103);
            V rod{-.75,.094,1.13};
            cylinder(p+Z*.099,p+rod+Z*.099,.016,99);
            cylinder(p+Z*.099,p+rod*.135+Z*.099,.023,148);
            for(int s:{-1,1}){
                V o=p+Y*(s*.444)+Z*.088;
                cylinder(o,o+Z*.004,.011,76);
            }
            cylinder(p+rod*.93+Z*.099,p+rod+Z*.099,.022,38);
            grip1=p+rod*.949+Z*.099;
            grip2=p+rod*.66+Z*.099;
            // Knuckles curl around the pole in opposite directions.
            V dir=rod.unit(),across=Y.cross(dir).unit();
            for(int side:{-1,1}) {
                V centre=side<0?grip2:grip1;
                for(int finger=0;finger<4;finger++){
                    V knuckle=centre+dir*((1.5-finger)*.021)+across*.034;
                    V pad=knuckle-Y*(side*.03)-across*.011;
                    ball(knuckle,{.016,.029,.012},skin,dir,across);
                    ball(pad,{.016,.017,.011},skin,dir,across);
                }
            }
        } else if (kneel) {
            grip1={.54,.271,.055};
            grip2={.8+.14*cos(t),-.152+.08*sin(t),.106};
            V p=grip2-Z*.066;
            for(double d:{-.062,0.,.062}) ball(p+X*d,{.089,.121,.04},234,Z,X,1);
        } else {
            V p{.92,.075*cos(t),0};
            cylinder(p,p+Z*.048,.276,42);
            cylinder(p+Z*.048,p+Z*.128,.28,246);
            cylinder(p+Z*.128,p+Z*.154,.202,121);
            cylinder(p+Z*.154,p+Z*.365,.164,248);
            cylinder(p+Z*.365,p+Z*.395,.14,77);
            for(int i=0;i<18;i++) {
                V d=Y*sin(tau*i/18)+X*cos(tau*i/18);
                cylinder(p+d*.163+Z*.19,p+d*.163+Z*.31,.008,133);
            }
            cylinder(p+Z*.395,p+Z*.402,.1,118);
            cylinder(p+Z*.402,p+Z*.409,.081,202);
            V h{.49,.08*sin(t),1.01};
            cylinder(p-X*.18+Z*.11,h,.044,103);
            cylinder(h-Y*.27,h+Y*.27,.024,59);
            for(int s:{1,-1}) cylinder(p-X*.211+Y*(.122*s)+Z*.1,p-X*.211+Y*(.17*s)+Z*.1,.10,45);
            grip1=h+Y*.207;
            grip2=h-Y*.207;
        }
        arm(top+Y*.19-up*.026,grip1,1,skin);
        arm(top-Y*.19-up*.026,grip2,-1,skin);
        if(type==1)for(auto &v:pts) {
            // Shorter second sweeper. Keep the blade on its original course.
            double amount=clamp((v.p.z-.91)*2,0.,1.);
            v.p.z-=amount*.06;
            v.p.y*=1-amount*.095;
        }
    }
};

struct Camera {
    V right,down,view,origin;
    V project(V p)const{
        return origin+V{p.dot(right),p.dot(down),p.dot(view)};
    }
};

template<typename Shader>
void raster(const Model& model,const Camera& basis,int w,int h,Shader emit) {
    vector<V> projected;
    projected.reserve(model.pts.size());
    for(const auto& p:model.pts) projected.push_back(basis.project(p.p));
    for(auto face:model.faces) {
        V a=projected[face.a],b=projected[face.b],c=projected[face.c];
        V u=b-a,v=c-a;
        double d=u.x*v.y-u.y*v.x;
        if(abs(d)<1e-8) continue;
        int x0=max(0,(int)ceil(min({a.x,b.x,c.x}))), x1=min(w-1,(int)floor(max({a.x,b.x,c.x})));
        int y0=max(0,(int)ceil(min({a.y,b.y,c.y}))), y1=min(h-1,(int)floor(max({a.y,b.y,c.y})));
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            double t=((x-a.x)*v.y-(y-a.y)*v.x)/d;
            if(t<0 || t>1)continue;
            double s=((y-a.y)*u.x-(x-a.x)*u.y)/d;
            if(s<0 || t+s>1)continue;
            emit(y*w+x,a.z+u.z*t+v.z*s,face,t,s);
        }
    }
}

struct ShadowMap {
    Camera cam;
    vector<float> depths;
    ShadowMap(const Model& model,V direction):depths(M*M,-10) {
        V u=direction.cross(X).unit(),v=u.cross(direction);
        double scale=M/3.35;
        cam={u*scale,v*scale,direction,{M/2-scale*.53*u.z,M/2-scale*.53*v.z,0}};
        raster(model,cam,M,M,[&](int i,double z,Face,double,double){
            depths[i]=max(depths[i],(float)z);
        });
    }
    double distance(V p)const{
        V q=cam.project(p);
        int x=(int)floor(q.x+.5),y=(int)floor(q.y+.5);
        if((unsigned)x>=M || (unsigned)y>=M) return 0;
        return depths[y*M+x]-q.z;
    }
};

struct Fragment {V p,n; double shade=0,z=-20;};
constexpr int samples=108;

// Integrate visibility against a hemisphere of parallel depth maps.
// Reuse the same geometry and occlusion for all 24 viewing angles.
struct Scene {
    Model model;
    vector<ShadowMap> maps;
    Scene(int phase,int type):model(phase,type){
        for(int i=0;i<samples;i++) {
            double z=(i+.5)/samples,rad=sqrt(1-z*z),a=2.39996323*i;
            maps.emplace_back(model,V{cos(a)*rad,sin(a)*rad,z});
        }
    }
    // +Y projected down and +Z projected up at 52 degrees elevation.
    template<int ratio=1> void render(int col,unsigned char* out,int stride){
        constexpr int W=168*ratio,H=176*ratio,SS=ratio==1?4:2;
        double turn=tau*col/24,c=cos(turn),s=sin(turn);
        V lateral{c,-s,0},front{s,c,0};
        V screenDown=front*.788-Z*.616,eye=front*.616+Z*.788;
        V sun=(Z-lateral*.64-front*.36).unit();
        double scale=56*SS*ratio;
        Camera cam={lateral*scale,screenDown*scale,eye,{84*ratio*SS-.5,92*ratio*SS-.5,0}};
        vector<Fragment> pix(W*H*SS*SS);
        raster(model,cam,W*SS,H*SS,[&](int i,double z,Face f,double t,double u){
            if (z<pix[i].z) return;
            Vertex a=model.pts[f.a],b=model.pts[f.b],c=model.pts[f.c];
            pix[i]={a.p*(1-t-u)+b.p*t+c.p*u,(a.n*(1-t-u)+b.n*t+c.n*u).unit(),a.shade,z};
        });
        array<double,samples> light;
        double floorSum=0;
        for(int i=0;i<samples;i++){
            V dir=maps[i].cam.view;
            light[i]=.75+9*pow(max(0.,dir.dot(sun)),12);
            floorSum+=light[i]*dir.z;
        }
        vector<double> close(W*H),far(W*H);
        for(int y=0;y<H;y++)for(int x=0;x<W;x++){
            V p=lateral*(((x+.5)/ratio-84)/56)+front*(((y+.5)/ratio-92)/(56*.788));
            double shade=0,contact=0;
            for(int i=0;i<samples;i++){
                const auto& map=maps[i];
                double dist=map.distance(p);
                if(dist>.002) {
                    double w=light[i]*map.cam.view.z;
                    shade+=w;
                    contact+=w*clamp(1.35-dist*2.85,0.,1.);
                }
            }
            close[y*W+x]=contact/floorSum;
            far[y*W+x]=shade/floorSum;
        }
        // Blur the wide penumbra separately to keep the shoe contacts sharp.
        auto blur=[](vector<double>& field,int radius){
            vector<double> tmp(field.size());
            double div=1./(2*radius+1);
            for(int y=0;y<H;y++){
                double sum=0;
                for(int x=-radius;x<W;x++){
                    if(x+radius<W)sum+=field[y*W+x+radius];
                    if(x>radius)sum-=field[y*W+x-radius-1];
                    if(x>=0)tmp[y*W+x]=sum*div;
                }
            }
            for(int x=0;x<W;x++){
                double sum=0;
                for(int y=-radius;y<H;y++){
                    if(y+radius<H)sum+=tmp[(y+radius)*W+x];
                    if(y>radius)sum-=tmp[(y-radius-1)*W+x];
                    if(y>=0)field[y*W+x]=sum*div;
                }
            }
        };
        blur(close,ratio);
        for(int i=0;i<3;i++)blur(far,5*ratio);
        for(int y=0;y<H;y++){
            for(int x=0;x<W;x++){
                double fade=clamp((min({x,y,W-1-x,H-1-y})/double(ratio)-1.)*.045,0.,1.);
                fade=fade*fade*(3-2*fade);
                double floorAlpha=clamp((far[y*W+x]*.395+close[y*W+x]*.47-.008)*fade,0.,1.);
                double value=0,alpha=0;
                for(int j=0;j<SS;j++)for(int k=0;k<SS;k++){
                    Fragment f=pix[((y*SS+j)*W*SS+x*SS+k)];
                    if(f.z==-20){
                        alpha+=floorAlpha;
                        value+=floorAlpha*12;
                        continue;
                    }
                    V n=f.n,p=f.p+n*.007;
                    double illuminance=0,visibility=0;
                    for(int i=0;i<samples;i++){
                        const auto& map=maps[i];
                        double a=n.dot(map.cam.view);
                        if(a<=0)continue;
                        if(map.distance(p)<=.003){
                            illuminance+=light[i]*a;
                            visibility+=a;
                        }
                    }
                    illuminance/=floorSum;
                    visibility/=samples*.5;
                    // Broad white floor bounce plus sky, weighted by ambient access.
                    double bounce=.11+.14*(1-n.z)*(.52+.48*min(1.,f.p.z*2));
                    double mood=sqrt(bounce*.71+.774*illuminance+.07*visibility);
                    double v=f.shade*mood+min(1.,(255-f.shade)/170)*24*illuminance*illuminance;
                    // Fine grain on bright cotton and matte equipment.
                    if(ratio>1 && f.shade>205){
                        double mottling=sin(801*f.p.x+483*f.p.y+167*f.p.z)*cos(611*f.p.z-327*f.p.y);
                        v+=mottling*7;
                    }
                    value+=clamp(v,0.,255.);
                    alpha++;
                }
                unsigned char *p=out+(y*stride+x)*4;
                p[0]=p[1]=p[2]=alpha>0?round(value/alpha):0;
                p[3]=round(255*alpha/(SS*SS));
            }
        }
    }
};

int main(int argc,char** argv){
    const char *files[]={"sweep.webp","sweep-bun.webp","scrub.webp","buffer.webp","arrival.webp"};
    int first=argc>1?atoi(argv[1]):0,last=argc>1?first+1:5;
    if(first<0 || first>4)return 1;
    for(int i=first;i<last;i++) {
        bool arrival=i==4;
        int w=arrival?4*672:24*168,h=8*176;
        vector<unsigned char> bytes(w*h*4);
        if(arrival){
            // One angle of the first employee, all phases at 4x magnification.
            // Render one at a time to bound the memory use of the depth buffer.
            for(int j=0;j<8;j++){
                Scene scene(j,0);
                int x=(j%4)*672,y=(j/4)*704;
                scene.render<4>(1,bytes.data()+4*(w*y+x),w);
            }
        } else {
            vector<thread> workers;
            for(int j=0;j<8;j++)workers.emplace_back([&,j]{
                Scene scene(j,i);
                for(int k=0;k<24;k++)
                    scene.render(k,bytes.data()+4*(w*j*176+k*168),w);
            });
            for(auto &t:workers)t.join();
        }
        uint8_t* webp=nullptr;
        size_t size=WebPEncodeRGBA(bytes.data(),w,h,w*4,arrival?96:92,&webp);
        FILE *file=fopen(files[i],"wb");
        if(!file || !size)return 1;
        fwrite(webp,1,size,file);
        WebPFree(webp);
        fclose(file);
        fprintf(stderr,"%s - %zu bytes\n",files[i],size);
    }
}
