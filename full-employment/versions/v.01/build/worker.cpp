// Orthographic character study, in metres. Local +X faces the work, +Z is up.
// See workers.py for the sprite sheet build.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>

using namespace std;
constexpr float pi = 3.14159265f, tau = 2*pi;
constexpr float slope = .76f, rise = .64992307f;
struct V {
    float x=0,y=0,z=0;
    V operator+(V a) const {return {x+a.x,y+a.y,z+a.z};}
    V operator-(V a) const {return {x-a.x,y-a.y,z-a.z};}
    V operator*(float a) const {return {x*a,y*a,z*a};}
    float dot(V a) const {return x*a.x+y*a.y+z*a.z;}
    V cross(V a) const {return {y*a.z-z*a.y,z*a.x-x*a.z,x*a.y-y*a.x};}
    float len() const {return sqrtf(dot(*this));}
    V unit() const {return (*this)*(1.f/max(1e-9f,len()));}
};
const V X{1,0,0},Y{0,1,0},Z{0,0,1};
V lerp(V a,V b,float t){return a+(b-a)*t;}
float sq(float a){return a*a;}
struct Vertex { V p,n; };
struct Face { int i,j,k; float colour,gloss; };
vector<Vertex> mesh;
vector<Face> faces;
struct Shade {V p; float w,h,a;};
vector<Shade> shadows;

// Surface coordinates are azimuth and height respectively. Rings can also
// be open for flat pattern pieces, e.g. the lapels, collar and shirting.
template<class F> void net(int count,int rings,float colour,float gloss,F point,bool closed=true){
    int base=mesh.size(), cols=count+!closed;
    for(int r=0;r<=rings;r++)
        for(int i=0;i<cols;i++)
            mesh.push_back({point(tau*i/count, r),{}});
    for(int r=0;r<=rings;r++)
        for(int i=0;i<cols;i++) {
            int a=base+cols*r+i,b=closed && i==cols-1?a-i:a+1;
            int c=closed && i==0?a+cols-1:a-1;
            if(!closed){b=min(b,a+cols-1-i);c=max(c,a-i);}
            V tangent=mesh[b].p-mesh[c].p;
            V up=mesh[a+(r<rings?cols:0)].p-mesh[a-(r>0?cols:0)].p;
            mesh[a].n=tangent.cross(up).unit();
            if(r<rings&&i<count){
                faces.push_back({a,b,a+cols,colour,gloss});
                faces.push_back({b,b+cols,a+cols,colour,gloss});
            }
        }
}
void egg(V p,V x,V y,V z,float c,float g=10,int n=16){
    net(n,n/2,c,g,[=](float a,int j) {
        float t=pi*(j*2.f/n-.5f);
        return p+(x*cosf(a)+y*sinf(a))*max(.001f,cosf(t))+z*sinf(t);
    });
}
void sphere(V p,float r,float c,float g=12){egg(p,X*r,Y*r,Z*r,c,g,10);}
void pipe(V p,V q,float r,float c,float g=12,int n=10){
    V d=(q-p).unit(),v=d.cross(fabsf(d.y)<.94?Y:X).unit()*r,w=d.cross(v);
    net(n,1,c,g,[=](float a,int j){return (j?q:p)+v*cosf(a)+w*sinf(a);});
}
void patch(V a,V b,V c,V d,float col,float g=14){
    net(1,1,col,g,[=](float t,int j){return j?(t?c:d):(t?b:a);},false);
}
// Curved, tapered tailoring, with creased and bunched cloth at joints.
void cloth(V p,V q,float top,float bottom,float colour,float phase,bool leg){
    V axis=(q-p).unit(),side=axis.cross(X).unit(),front=side.cross(axis);
    int samples=28;
    net(26,samples,colour,19,[=](float a,int j){
        float t=float(j)/samples, r=top+(bottom-top)*t;
        float folds=cosf(5*a+phase)*.042f + sinf(9*a+.9f*t)*.025f;
        float kink=t*29+phase+5.4f*cosf(a+.3f)+2.4f*sinf(a*2+t*4);
        folds+= (.06f*max(0.f,1-3*t)+.084f*powf(t,3)+.009f)*(sinf(kink)+.37f*sinf(kink*1.7f));
        r*=1+folds+.08f*sinf(pi*t);
        if(j==0||j==samples)r*=.04f;
        if(!leg&&j==1)r*=.62f;
        return lerp(p,q,t)+(front*(cosf(a)*(leg?1.08f:1.f))+side*sinf(a))*r;
    });
}
V joint(V start,V end,V bend,float upper,float lower){
    V d=end-start, v=d.unit();
    float a=(sq(upper)-sq(lower)+d.dot(d))/(2*d.len());
    return start+v*a+(bend-v*bend.dot(v)).unit()*sqrtf(max(.001f,sq(upper)-sq(a)));
}
void shoe(V base,float pitch){
    V f=X*cosf(pitch)+Z*sinf(pitch),u=Z*cosf(pitch)-X*sinf(pitch);
    // Hard sole, patent uppers, cap and laces.
    auto sole=[=](float a,float t){
        float ca=cosf(a),sa=sinf(a);
        return base+f*(.044f+.132f*ca)+Y*(sa*(.052f+.008f*ca))+u*(.011f+.017f*t+.012f*powf(max(0.f,ca),5));
    };
    net(28,2,11,17,[=](float a,int j){return j?sole(a,j-1):base+u*.012f;});
    net(28,8,19,56,[=](float a,int j){
        float t=j/8.f;
        return lerp(sole(a,1),base+u*.142f,powf(t,1.8f))+u*((.023f-.024f*cosf(a))*sinf(t*pi));
    });
    for(int i=0;i<4;i++)pipe(base+f*(.029f+i*.011f)+Y*.025f+u*(.123f-i*.008f),base+f*(.029f+i*.011f)-Y*.025f+u*(.123f-i*.008f),.002f,54);
    shadows.push_back({base+X*.04f,.122f,.055f,.68f});
}
void head(V p,float lean){
    V f=X*cosf(lean)-Z*sinf(lean),u=X*sinf(lean)+Z*cosf(lean);
    V side=Y*.945f-f*.327f; f=f*.945f+Y*.327f;
    auto h=[=](float x,float y,float z){return p+f*x+side*y+u*z;};
    // Chin to hairline. Distinct cheeks and recessed sockets.
    float o[]={.048,.037,.017,.004,.002,.001,-.003,-.009,-.01,-.01};
    float w[]={.021,.057,.074,.092,.094,.087,.096,.094,.065,.006};
    float d[]={.022,.045,.063,.071,.075,.073,.076,.075,.052,.006};
    float z[]={-.118,-.105,-.077,-.043,-.019,.005,.032,.07,.098,.116};
    net(28,9,212,13,[&](float a,int i){
        return h(o[i]+cosf(a)*w[i],sinf(a)*d[i],z[i]);
    });
    egg(h(.091,0,-.023),f*.020f,side*.014f,(u-f*.33f)*.030f,183);
    pipe(h(.091,-.021,-.065),h(.091,.021,-.065),.004,89);
    for(int i:{-1,1}){
        egg(h(-.004,.073*i,-.017),f*.017f,side*.015f,u*.026f,162);
        egg(h(.085,.027*i,-.006),f*.007f,side*.013f,u*.006f,53);
        pipe(h(.091,.013*i,.007),h(.08,.047*i,.014),.005,32);
    }
    // Combed hair, swept back in ridges, tapering to sideburns.
    net(60,20,17,32,[=](float a,int j){
        float ca=cosf(a),sa=sinf(a);
        float line=-.25f+.336f*ca+.28f*max(0.f,ca)-.20f*max(0.f,-ca);
        float lat=line+(1.56f-line)*j/20;
        float ripple=1+.029f*sinf(25*a-4*lat)+.012f*cosf(13*a+lat);
        return h(-.012f+.116f*ca*cosf(lat)*ripple,.085f*sa*cosf(lat)*ripple,.012+.13*sinf(lat)*ripple);
    });
    for(int j=0;j<12;j++){
        float v=(j-5.5f)/6;
        egg(h(.063-.03*sq(v),v*.064,.084-.023*sq(v)),f*.046f+u*.013f,side*.015f,u*.029f,21+4*cosf(j),30,12);
    }
}
void mop(V centre,V top){
    // A splayed wet fringe beneath a lacquered rail.
    shadows.push_back({centre,.110f,.255f,.42f});
    for(int j=0;j<65;j++){
        float t=(j-32)/32.f;
        for(int s:{-1,1}){
            float len=.098f+.023f*sinf(j*8+s);
            V p=centre+Y*(t*.289f)+Z*.052f;
            V q=centre+Y*(t*.333f+.025f*sinf(j*4.1f))+X*(s*len)+Z*.009f;
            pipe(p,q,.010,162+47*cosf(j*4.1+s),8,7);
            pipe(p+Z*.009f,q+Y*.006f,.006,232,7,6);
        }
    }
    V base=centre+Z*.064f,half=Y*.30f;
    pipe(base-half,base+half,.035,32,34);
    pipe(base-half+Z*.026f,base+half+Z*.026f,.011,102,52);
    V u=(top-base).unit();
    pipe(base,top,.016,38,52);
    pipe(base,base+u*.142f,.025,147,67);
    sphere(base,.046,47,43);
    pipe(top-u*.17f,top,.020,18,22);
    sphere(top,.020,18);
}
void character(int mode,float phase){
    mesh.clear(); faces.clear(); shadows.clear();
    bool walk=mode==0,scrub=mode==1;
    float cycle=tau*phase, pulse=sinf(cycle),beat=cosf(2*cycle);
    float sway=walk?.023f*pulse:0.f;
    float lean=walk?.182f+.024f*beat:(scrub?.584f+.211f*pulse:.01f);
    V up=X*sinf(lean)+Z*cosf(lean),front=X*cosf(lean)-Z*sinf(lean);
    V hip{scrub?.042f*pulse:0,sway,walk?.928f-.026f*beat:(scrub?.879f-.031f*pulse:.957f)};
    V shoulder=hip+up*.526f;
    shadows.push_back({{},.277f,.211f,.151f});
    for(int s:{-1,1}){
        float t=fmodf(phase+(s>0?.5f:0.f),1.f);
        float swing=walk?max(0.f,-sinf(t*tau)):0;
        float stride=walk?(t<.5f?.345f-1.38f*t:.345f*cosf(t*tau)-.11f*sinf(2*t*tau)):(scrub?-.224f*s:-.021f*s);
        float pitch=walk?.20f*powf(max(0.f,cosf(t*tau)),6)-.52f*powf(max(0.f,cosf((t-.593f)*tau)),6):0;
        V foot{stride,(walk?.094f:(scrub?.164f:.12f))*s,.125f*swing+max(-.17f*pitch,.072f*pitch)};
        V ankle=foot+Z*.098f;
        V thigh=hip+Y*(s*.093f);
        V knee=joint(thigh,ankle,X+Y*(.14f*s),.438,.426);
        shoe(foot,pitch);
        pipe(ankle-Z*.02f,ankle+Z*.08f,.047,15);
        cloth(lerp(knee,ankle,-.105f),lerp(knee,ankle,1.03f),.081,.071,25,1+s,true);
        cloth(lerp(thigh,knee,-.102f),lerp(thigh,knee,1.096f),.099,.078,27,2*s,true);
    }
    // Single-breasted jacket. A shaped waist, vents and a slight kick at the hem.
    net(54,34,24,21,[=](float a,int j){
        float t=j/34.f, y=sinf(a), x=cosf(a);
        float w=.191f-.031f*sinf(pi*t)+.023f*t;
        float d=.144f-.029f*sinf(pi*t);
        float tail=powf(1-t,4)*(.023f+.015f*sin(a*8+cycle));
        float fold=.007f*sinf(7*a+3*t+lean)+.003f*cosf(13*a-5*t)+.009f*sinf(7*a+33*t)*expf(-sq((t-.47f)*7));
        if(j>=30){float fac=sqrtf(max(.0001f,1-sq((j-30)*.25f)));w*=fac;d*=fac;}
        if(j==0){d*=.22f;w*=.22f;}
        return hip+up*(-.139f+.749f*t+tail*x)+front*((d+fold)*x-tail)+Y*(y*(w+fold));
    });
    auto chest=[=](float x,float y,float z){return hip+front*x+up*z+Y*y;};
    pipe(chest(0,0,.53),chest(.022,0,.694),.073,171);
    pipe(chest(0,0,.55),chest(.002,0,.63),.084,240,9,20);
    for(int s:{-1,1}){
        patch(chest(.124,0,.28),chest(.127,0,.56),chest(.070,.092*s,.60),chest(.133,.062*s,.46),229);
        patch(chest(.129,0,.272),chest(.116,.141*s,.498),chest(.088,.105*s,.592),chest(.148,.065*s,.459),43);
        patch(chest(.145,.046*s,.493),chest(.112,.088*s,.558),chest(.076,.073*s,.614),chest(.137,0,.555),242);
        pipe(chest(.092,.136*s,.153),chest(.116,.058*s,.137),.009,37);
    }
    patch(chest(.13,0,.276),chest(.156,.029,.458),chest(.142,0,.557),chest(.156,-.029,.458),21);
    sphere(chest(.141,0,.534),.021,17);
    for(int j=0;j<2;j++)sphere(chest(.118,.012,.126+.091*j),.011,12,62);
    head(chest(.044,0,.727),lean*.64f+(walk?.065f:(scrub?.132f:.031f)));
    V brush{walk?1.026f+.047f*beat:(scrub?1.12f+.28f*pulse:.719f),
            scrub?.073f*cosf(cycle):.052f,0};
    V top{walk?.285f+.032f*beat:(scrub?.369f+.224f*pulse:.283f),.255f,
          walk?1.47f+.031f*beat:(scrub?1.236f-.099f*pulse:1.592f)};
    V shaft=top-brush-Z*.064f;
    // A fixed length shaft slides between the hands when the worker leans.
    mop(brush,brush+Z*.064f+shaft.unit()*1.608f);
    for(int s:{-1,1}){
        V joint0=shoulder+Y*(.188f*s)-front*(.018f*s);
        V grip=top-shaft.unit()*(s>0?.151f:.518f);
        V elbow=joint(joint0,grip,Y*(s*.38f)-Z*.78f-X*.98f,.333,.344);
        V arm=(grip-elbow).unit();
        V side=arm.cross(Z).unit();
        cloth(lerp(joint0,elbow,-.169),lerp(joint0,elbow,1.134),.079,.058,26,s*2,false);
        egg(joint0,X*.081f,Y*.076f,Z*.068f,25,18);
        cloth(elbow-arm*.061f,grip-arm*.082f,.07,.053,27,s,false);
        pipe(grip-arm*.103f,grip-arm*.064f,.044,240);
        egg(grip-arm*.035f,arm*.072f,side*.045f,arm.cross(side)*.039f,173);
        for(int j=-2;j<2;j++)
            sphere(grip+shaft.unit()*(j*.019f)+X*.021f,.017,189);
        sphere(grip+Y*(s*.024f)+Z*.033f,.023,170);
    }
}

struct Pixel {float depth=-9,c,g; V normal;};
struct View {
    float co,si;
    V rotate(V p) const {return {p.x*co-p.y*si,p.y*co+p.x*si,p.z};}
    V project(V p) const {
        p=rotate(p);
        return {p.x,p.y*slope-p.z*rise,p.y*rise+p.z*slope};
    }
};
struct Rgba {unsigned char r,g,b,a;};
unsigned char value(float f){return roundf(clamp(f,0.f,255.f));}

void render(int azimuth,int scale,const char* filename){
    View view{cosf(tau*azimuth/16),sinf(tau*azimuth/16)};
    vector<Vertex> v;
    v.reserve(mesh.size());
    int w=4*scale,centre=w/2;
    vector<Pixel> screen(w*w);
    for(auto &a:mesh) {
        V p=view.project(a.p);
        p.x=p.x*scale+centre-.5f;
        p.y=p.y*scale+centre-.5f;
        v.push_back({p,view.project(a.n)});
    }
    for(auto &f:faces){
        auto a=v[f.i],b=v[f.j],c=v[f.k];
        V e=b.p-a.p,h=c.p-a.p;
        float det=e.x*h.y-e.y*h.x;
        if(fabsf(det)<1e-7f) continue;
        int i0=max(0,int(ceilf(min({a.p.x,b.p.x,c.p.x}))));
        int j0=max(0,int(ceilf(min({a.p.y,b.p.y,c.p.y}))));
        int i1=min(w-1,int(max({a.p.x,b.p.x,c.p.x})));
        int j1=min(w-1,int(max({a.p.y,b.p.y,c.p.y})));
        float inv=1/det;
        for(int y=j0;y<=j1;y++)
            for(int x=i0;x<=i1;x++){
                float u=((x-a.p.x)*h.y-(y-a.p.y)*h.x)*inv;
                float t=((y-a.p.y)*e.x-(x-a.p.x)*e.y)*inv;
                if(u<-.0001f||t<-.0001f||u+t>1.0001f)continue;
                float z=a.p.z+u*e.z+t*h.z;
                auto &hit=screen[y*w+x];
                if(z>hit.depth){
                    V n=(a.n*(1-u-t)+b.n*u+c.n*t).unit();
                    hit={z,f.colour,f.gloss,n.z<0?n*(-1):n};
                }
            }
    }
    // Orthographic obscurance from a spiral of neighbouring surface points.
    struct Offset { int dx,dy; float u,v; };
    Offset taps[44];
    for(int i=0;i<44;i++){
        float a=2.39996f*i,r=1.3f+scale*.147f*sq(i/44.f);
        auto &k=taps[i];
        k.dx=lroundf(cosf(a)*r);k.dy=lroundf(sinf(a)*r);
        k.u=float(k.dx)/scale;k.v=float(k.dy)/scale;
    }
    vector<Rgba> image(w*w);
    for(int y=0;y<w;y++)
        for(int x=0;x<w;x++){
            auto hit=screen[y*w+x];
            if(hit.depth<-8)continue;
            V n=hit.normal;
            float occ=0;
            for(auto &k:taps){
                int i=x+k.dx,j=y+k.dy;
                if(i<0||i>=w||j<0||j>=w)continue;
                float z=screen[j*w+i].depth;
                if(z<-8||fabsf(z-hit.depth)>.23f)continue;
                V l{k.u,k.v,z-hit.depth};
                float dist=l.len();
                occ+=max(0.f,n.dot(l)/dist-.05f)*max(0.f,1-dist*4.3f);
            }
            float ao=expf(-occ*.063f);
            V key=V{-.52f,-.74f,.713f}.unit();
            float diffuse=max(0.f,n.dot(key));
            float upward=n.z*slope-n.y*rise;
            float spec=powf(max(0.f,n.dot((key+Z).unit())),18);
            float rim=powf(max(0.f,n.dot(V{.79f,-.58f,.19f}.unit())),6);
            float light=hit.c*(.58f+.15f*upward+.75f*diffuse)+hit.g*(spec*1.54f+rim*1.36f+.65f*sq(1-n.z));
            auto l=value(light*ao);
            image[y*w+x]={l,l,l,255};
        }
    // A second projection onto the paper gives a soft shadow just below the
    // shoe, fringe and standing figure. Avoid anchoring the raised foot.
    for(auto &sh:shadows){
        V p=view.rotate(sh.p);
        if(sh.w>.2f){p.x+=.109f;p.y+=.089f;}
        float opacity=sh.a*expf(-p.z*11);
        float size=max(sh.w,sh.h)*2.8f;
        for(int y=max(0,int((p.y*slope-size)*scale)+centre); y<min(w,int((p.y*slope+size)*scale)+centre);y++)
            for(int x=max(0,int((p.x-size)*scale)+centre);x<min(w,int((p.x+size)*scale)+centre);x++){
                auto &pixel=image[y*w+x];
                if(pixel.a==255)continue;
                float dx=(x-centre+.5f)/scale-p.x,dy=(y-centre+.5f)/scale/slope-p.y;
                float rx=dx*view.co+dy*view.si,ry=dy*view.co-dx*view.si;
                float d=sq(rx/sh.w)+sq(ry/sh.h);
                if(d<7){
                    float a=opacity*expf(-d);
                    pixel.a=value(pixel.a+(255-pixel.a)*a);
                }
            }
    }
    FILE *fp=fopen(filename,"wb");
    if(!fp){perror(filename);exit(1);}
    fwrite(image.data(),sizeof(Rgba),image.size(),fp);
    fclose(fp);
}
int main(int argc,char** argv){
    if(argc!=6){fprintf(stderr,"worker MODE PHASE ANGLE SCALE FILENAME\n");return 1;}
    character(atoi(argv[1]),atof(argv[2]));
    render(atoi(argv[3]),atoi(argv[4]),argv[5]);
}
