// Offline miniature costume and prop renderer. No external model or texture data.
// Run this file offline in a scratch directory, then copy the six WebPs to the new version.
// c++ -O3 -std=c++17 figures.cpp -I$(brew --prefix webp)/include -L$(brew --prefix webp)/lib -lwebp -o render && ./render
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
// 24 directions from +X toward +Y by 10 poses, 40 pixels/m, floor anchor (64,72).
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
    // Soft volumes with one side drawn into a belt, cuff or seam.
    void seam(V a,V b,double r,double shade){
        V n=(a-b).unit();
        loft(a,b,abs(n.z)>.8?X:Z,{{0,r,r},{1,r,r}},shade,0,6);
    }
    void cable(V a,V b,V c,double r,double shade,int count=9){
        V p=a;
        for(int i=1;i<=count;i++){
            double t=double(i)/count;
            V q=a*((1-t)*(1-t))+b*(2*t*(1-t))+c*(t*t);
            seam(p,q,r,shade);
            p=q;
        }
    }
    void ring(V p,V axis,double r,double section,double shade){
        V a=axis.cross(abs(axis.z)>.8?X:Z).unit(),b=axis.cross(a);
        auto point=[&](double angle){return p+a*(r*cos(angle))+b*(r*sin(angle));};
        for(int i=0;i<22;i++)seam(point(i*tau/22),point((i+1)*tau/22),section,shade);
    }
    void shoe(V ankle,double tilt,double toeOut) {
        V f=X*cos(toeOut)+Y*sin(toeOut),y=Z.cross(f);
        V up=Z*cos(tilt)+f*sin(tilt);
        f=y.cross(up);
        // Lace-up waterproof work shoe. Flat tread, raised heel and fitted tongue.
        V o=ankle+f*.048-up*.066;
        loft(o-up*.022,o+up*.017,f,{
            {0,.001,.001},{.001,.145,.057},{.35,.146,.061},{1,.144,.063},{1.01,.001,.001}
        },19,.22);
        loft(o+up*.006,o+up*.153,f,{
            {0,.147,.062},{.18,.148,.062},{.29,.135,.058},{.42,.101,.057},
            {.78,.072,.057},{.95,.068,.057},{1,.001,.001}
        },45,.12);
        ball(ankle,{.074,.052,.071},43,up,f);
        for(int i=1;i<4;i++){
            V p=ankle+f*(.057+i*.017)+up*(.067-i*.014);
            seam(p-y*.027-f*.009,p+y*.027+f*.009,.004,102);
            seam(p-y*.027+f*.009,p+y*.027-f*.009,.004,88);
        }
    }
    void leg(V hip,V knee,V ankle,int type) {
        double outerShade=type==4?214:type==1?235:248;
        double width=type==3?1.14:type==1?.91:1.;
        V out=Y*(hip.y>0?1:-1);
        // Loose cargo trousers under tension at the bent knee.
        loft(hip,knee,Y,{
            {-.18,.001,.001}, {-.125,.115*width,.099}, {.02,.123*width,.136}, {.21,.115*width,.125},
            {.41,.104*width,.110}, {.69,.088,.094}, {.75,.098,.099}, {.81,.085,.086},
            {.86,.095,.1},{.94,.081,.095},{1,.084,.09}, {1.12,.072,.065}, {1.2,.001,.001}
        },outerShade,1);
        loft(knee,ankle,Y,{
            {-.15,.001,.001},{-.09,.071,.081},{0,.09,.093},{.12,.082,.081},
            {.16,.092,.091},{.25,.078,.084},{.37,.095,.098},{.66,.078,.083},
            {.72,.085,.09},{.76,.067,.068},{.84,.082,.083},{.88,.072,.061},
            {.935,.077,.069},{.96,.068,.065},{1,.06,.06},{1.01,.001,.001}
        },outerShade-.5,1.24);
        V mid=hip+(knee-hip)*.32;
        seam(hip+out*(.113*width),mid+out*(.112*width),.004,194);
        seam(mid+out*(.112*width),knee+out*.086,.004,194);
        V lower=knee+(ankle-knee)*.4;
        seam(knee+out*.087,lower+out*.09,.004,194);
        seam(lower+out*.09,ankle+out*.064,.004,194);
        V d=ankle-knee;
        cylinder(ankle-d*.089,ankle-d*.014,.069,outerShade-16);
        if(type==0 || type==3 || type==5){
            V c=hip+(knee-hip)*.42+out*(.099*width);
            V v=(knee-hip).unit(),u=v.cross(out);
            loft(c-v*.075,c+v*.073,u,{{0,.01,.01},{.02,.072,.033},{.69,.076,.033},{.99,.058,.028},{1,.01,.01}},outerShade-.5,1.1);
            seam(c-v*.036+out*.032-u*.066,c-v*.036+out*.032+u*.066,.009,outerShade-43);
        }
    }
    void arm(V shoulder,V hand,int s,double skin,int type){
        V elbow=bend(shoulder,hand,V{-.58,s*.56,-1},.311,.346);
        bool cuffed=type==0 || type==2 || type==4;
        double cloth=type==3?219:type==0?222:250;
        loft(shoulder,elbow,Y,{
            {-.29,.001,.001},{-.265,.036,.036},{-.21,.065,.07},{-.1,.083,.086},
            {.09,.091,.092},{.19,.088,.078},{.49,.074,.078},{.54,.086,.086},
            {.59,.068,.071},{.7,.079,.074},{.81,.067,.069},{.93,.073,.077},
            {1.06,.066,.07},{1.18,.001,.001}
        },cloth,.98);
        V d=hand-elbow;
        if(cuffed){
            loft(elbow,hand,Y,{
                {-.1,.01,.01},{0,.058,.056},{.19,.061,.059},{.344,.058,.057},
                {.55,.045,.048},{.79,.032,.03},{.98,.03,.032}
            },skin,.06);
            loft(elbow,hand,Y,{
                {-.12,.001,.001},{0,.075,.074},{.05,.069,.068},{.117,.079,.078},
                {.16,.068,.069},{.21,.078,.081},{.255,.073,.069},{.308,.081,.075},
                {.327,.078,.077},{.34,.042,.044}
            },cloth-12,1.19);
            ring(elbow+d*.303,d.unit(),.075,.005,cloth-58);
        } else{
            loft(elbow,hand,Y,{
                {-.13,.001,.001},{-.04,.062,.061},{.1,.071,.074},{.16,.078,.077},
                {.22,.061,.064},{.26,.069,.066},{.37,.06,.064},{.51,.055,.057},
                {.55,.064,.065},{.68,.051,.052},{.72,.054,.053},{.8,.045,.045},
                {.81,.001,.001}
            },cloth,1.);
            cylinder(hand-d*.29,hand-d*.16,.046,cloth-15);
            cylinder(hand-d*.172,hand-d*.166,.047,cloth-61);
        }
        double glove=type==1?179:type==4?205:type==2?102:69;
        cylinder(hand-d*.212,hand,.041,glove);
        ring(hand-d*.18,d.unit(),.041,.006,glove+25);
        ball(hand,{.047,.044,.061},glove,d.unit(),Y);
        ball(hand-Y*(s*.035)+Z*.018,{.028,.023,.036},glove);
        if(type==2 && s==1) for(int j=0;j<4;j++){
            V tip=hand+Y*((j-1.5)*.019)-Z*.018;
            cylinder(tip,tip+X*(.074-.006*abs(j-1)),.01,glove);
        }
    }
    void head(V base,double angle,int type,double skin,double phase) {
        double yaw=.12*sin(phase+.7)+(type==4?.22*sin(phase):type==5?-.32:0.);
        V y=Y*cos(yaw)-X*sin(yaw),forward=y.cross(Z);
        V n=Z*cos(angle)+forward*sin(angle),f=y.cross(n),o=base+n*.166;
        cylinder(base-Z*.04,o,.066,skin);
        loft(base,base+n*.065,f,{{-.63,.084,.081},{0,.102,.102},{.41,.119,.112},{1,.103,.099}},248,.8);
        ring(base+n*.061,n,.099,.006,176);
        loft(o,o+n*.136,f,{
            {-1.06,.045,.042},{-.93,.072,.065},{-.59,.09,.079},
            {-.3,.105,.091},{.18,.107,.091},{.55,.101,.089},{.95,.053,.047},{1,.001,.001}
        },skin,.1);
        ball(o+f*.046-n*.086,{.054,.069,.053},skin,n,f);
        ball(o+f*.107-n*.047,{.027,.019,.034},skin,n,f);
        for(int s:{-1,1}) {
            ball(o+y*(s*.089)-n*.03,{.022,.014,.034},skin,n,f);
            seam(o+y*(s*.021)+f*.104-n*.013,o+y*(s*.062)+f*.084-n*.017,.008,51);
            ball(o+y*(s*.042)+f*.093-n*.031,{.012,.012,.005},50,n,f);
        }
        seam(o+f*.10-n*.084-y*.021,o+f*.10-n*.084+y*.021,.006,89);
        double hair=type==3?93:type==5?60:type==4?25:35;
        ball(o-f*.028+n*.05,{.119,.105,.119},hair,n,f,.7);
        ball(o-f*.068+n*.003,{.073,.092,.118},hair,n,f,.64);
        if(type==1 || type==2) {
            V knot=o-f*.121+n*.106;
            ball(knot,{.079,.074,.083},hair,n,f,1);
            if(type==1){
                ball(knot-f*.05+n*.056,{.079,.076,.083},hair,n,f,1.1);
                ring(knot-f*.021+n*.015,(n-f).unit(),.074,.008,126);
            } else {
                // Hair tied back in a short swinging ponytail.
                V end=knot-f*.201-n*.066+y*(.046*sin(phase));
                loft(knot,end,y,{{-.02,.024,.031},{.19,.049,.049},{.62,.059,.055},{1,.017,.03}},hair,1.4);
                ring(knot-f*.061,(end-knot).unit(),.043,.009,157);
            }
        } else if(type==3 || type==5){
            // Six-panel cap with shaped bill and a darker underside.
            double cotton=type==5?66:218;
            V brim=o+n*.031+f*.108;
            ball(brim-n*.009,{.108,.104,.012},46,n,f);
            ball(brim,{.109,.106,.015},cotton,n,f);
            loft(o-f*.012,o-f*.012+n*.2,f,{{.04,.114,.114},{.078,.138,.122},{.24,.139,.126},
               {.52,.129,.119},{.72,.103,.096},{.86,.068,.057},{.91,.002,.002}},cotton,.4);
            ring(o-f*.012+n*.023,n,.132,.008,cotton-33);
            ball(o-f*.012+n*.183,{.018,.018,.012},cotton-28,n,f);
        } else {
            for(int i=0;i<58;i++) {
                double a=2.399963*i,h=(i+.5)/58,r=sqrt(1-h*h);
                V offset=f*(.097*r*cos(a)-.024)+n*(.09*h+.052)+y*(.086*r*sin(a));
                V sweep=(n*(.12+.14*sin(a))+f*.52+y*.43).unit();
                double curl=type==4?.034:.021;
                ball(o+offset*(type==4?1.19:1.),{curl,curl,curl+.009},hair-4+7*sin(6*a),sweep,f,.5);
            }
        }
    }

    void polisher(double t,V& grip1,V& grip2) {
        V p{.91,.16*cos(t),0};
        // Bristle skirt, two rubber bumpers and a spun metal deck.
        cylinder(p,p+Z*.042,.276,44);
        cylinder(p+Z*.042,p+Z*.084,.292,71);
        loft(p+Z*.064,p+Z*.16,X,{
            {0,.29,.29},{.28,.295,.295},{.49,.289,.289},
            {.94,.233,.233},{1,.211,.211},{1.001,.001,.001}
        },250,0,32);
        ring(p+Z*.092,Z,.289,.009,208);
        cylinder(p+Z*.16,p+Z*.194,.193,84);
        cylinder(p+Z*.194,p+Z*.379,.158,239);
        for(int i=0;i<20;i++) {
            V d=Y*sin(tau*i/20)+X*cos(tau*i/20);
            cylinder(p+d*.158+Z*.203,p+d*.158+Z*.375,.008,126);
        }
        cylinder(p+Z*.379,p+Z*.404,.169,80);
        cylinder(p+Z*.404,p+Z*.423,.148,232);
        cylinder(p+Z*.423,p+Z*.431,.109,85);
        for(int i=-3;i<=3;i++) {
            double y=i*.023,x=sqrt(.098*.098-y*y);
            seam(p+V{-x,y,.432},p+V{x,y,.432},.006,229);
        }
        V h{.47,.086*cos(t),1.01+.02*sin(2*t)};
        V mount=p-X*.198+Z*.14,d=h-mount;
        cylinder(mount,h,.036,104);
        cylinder(mount+d*.48,mount+d*.564,.045,57);
        cylinder(mount+d*.23,mount+d*.474,.071,229);
        cable(mount+X*.072+Z*.104,mount-Y*.176+Z*.361,h-Y*.023,.009,42);
        cylinder(h-Y*.285,h+Y*.285,.025,56);
        box(h,{.058,.095,.059},239);
        box(h+Z*.059,{.041,.068,.006},65);
        for(int s:{1,-1}){
            V o=p-X*.211+Y*(.158*s)+Z*.1;
            cylinder(o-Y*.026,o+Y*.026,.10,42);
            cylinder(o-Y*.029,o+Y*.029,.061,179);
            cylinder(o-Y*.035,o+Y*.035,.021,64);
            cylinder(h+Y*(.136*s),h+Y*(.279*s),.029,45);
            seam(h+Y*(.127*s),h+Y*(.22*s)+X*.035,.012,124);
        }
        grip1=h+Y*.209;grip2=h-Y*.209;
    }
    void pole(V p,V rod,V& grip1,V& grip2,bool mop) {
        cylinder(p,p+rod,.016,mop?130:102);
        cylinder(p,p+rod*.135,.023,152);
        cylinder(p+rod*.857,p+rod*1.02,.022,44);
        cylinder(p+rod*.821,p+rod*.849,.023,65);
        cylinder(p+rod*.57,p+rod*.768,.021,69);
        grip1=p+rod*.985;
        grip2=p+rod*(mop?.749:.692);
    }
    void sweep(double t,bool blade,V& grip1,V& grip2) {
        V p=blade ? V{1.08+.08*cos(2*t),.06*sin(t),0} : V{1.05+.09*cos(2*t),.07*sin(t),0};
        double w=blade?.54:.44;
        if(blade){
            box(p+Z*.017,{.068,w,.014},40);
            box(p+Z*.051,{.077,w,.026},249);
            box(p+Z*.077,{.033,w-.021,.006},207);
        } else {
            for(int i=-19;i<=19;i++){
                double offset=i*w/20;
                V v=p+V{-.014+.006*sin(i*2),offset,.001};
                V end=p+V{.021,.947*offset,.086};
                cylinder(v-X*.035,end-X*.031,.024,116+cos(i*4)*21);
                cylinder(v+X*.029,end+X*.024,.024,100+cos(i*3)*22);
            }
            box(p+Z*.103,{.072,w-.012,.024},244);
            box(p+Z*.13,{.053,w-.026,.004},207);
        }
        V base=p+Z*(blade?.082:.133);
        V rod{-.715+.024*cos(t),.124-.08*sin(t),blade?1.13:1.083};
        box(base+Z*.018,{.038,.065,.026},84);
        pole(base,rod,grip1,grip2,false);
        for(int s:{-1,1}){
            V o=base+Y*((w-.060)*s);
            cylinder(o,o+Z*.007,.011,73);
            if(!blade) seam(base+Y*(s*.331),base+rod*.143,.009,96);
        }
    }
    void mop(double t,V& grip1,V& grip2) {
        V p{.94+.1*cos(2*t),.53*sin(t),0};
        // Twisted cotton strings fan out and trail the ferrule across the floor.
        for(int i=0;i<39;i++){
            double a=i*2.399963, r=.078+.125*sqrt((i+.5)/39);
            V end=p+V{r*cos(a)-.035,r*sin(a)-.073*cos(t),.018+.012*cos(i*9.)};
            V mid=p+V{r*.61*cos(a),r*.62*sin(a),.077+.023*sin(i*8)};
            V start=p+V{.048*cos(a),.046*sin(a),.111};
            cable(start,mid,end,.014+.005*(1+sin(11*i)),176+54*cos(i*4.89),5);
        }
        V base=p+Z*.097;
        V rod{-.637-.076*cos(2*t),-.419*sin(t)+.066,1.114+.037*cos(2*t)};
        cylinder(base,base+rod*.048,.064,87);
        cylinder(base+rod*.048,base+rod*.083,.05,213);
        pole(base,rod,grip1,grip2,true);
    }
    void cart(double t,V& grip1,V& grip2){
        V c{.90,0,0};
        // Four castors and an industrial pressed steel chassis.
        for(int s:{-1,1}) for(int j:{-1,1}){
            V wheel=c+V{.284*s,.195*j,.071};
            cylinder(wheel-Y*.018,wheel+Y*.018,.071,48);
            cylinder(wheel-Y*.021,wheel+Y*.021,.038,177);
            cylinder(wheel,wheel+Z*.093,.023,86);
        }
        box(c+Z*.178,{.354,.261,.026},100);
        box(c+Z*.204,{.357,.266,.015},225);
        // Open bucket, bail, wringer and a hanging washcloth.
        V p=c+X*.145+Z*.223;
        loft(p,p+Z*.354,X,{
            {0,.117,.15},{.064,.151,.195},{.926,.18,.221},{1,.182,.222},
            {1,.162,.202},{.891,.161,.20},{.881,.001,.001}
        },243,.1,28);
        loft(p+Z*.314,p+Z*.317,X,{{0,.16,.199},{1,.16,.199},{1,.001,.001}},82,0,24);
        box(p+V{-.056,0,.401},{.074,.16,.05},98);
        for(int i=0;i<3;i++){
            V bar=p+V{-.109+.052*i,0,.451};
            cylinder(bar-Y*.159,bar+Y*.159,.021,198);
        }
        cable(p+V{.01,-.223,.321},p+V{.378,0,.118},p+V{.01,.223,.321},.009,70);
        cylinder(p+V{-.028,-.13,.412},p+V{.088,-.13,.802},.017,99);
        cylinder(p+V{.064,-.13,.748},p+V{.088,-.13,.802},.024,39);
        V back=c-X*.186;
        for(int s:{-1,1}){
            V post=back+Y*(s*.214)-X*.12+Z*.203;
            V handle=post+V{-.121,0,.798};
            cylinder(post,handle,.022,115);
            cylinder(back+Y*(s*.218)+X*.124+Z*.203,back+Y*(s*.218)+X*.124+Z*.853,.018,115);
            cylinder(post+Z*.483,back+Y*(s*.218)+X*.124+Z*.764,.013,137);
            cylinder(post+Z*.786,handle,.019,99);
        }
        V rail=back+V{-.241,0,1.001};
        cylinder(rail-Y*.244,rail+Y*.244,.028,62);
        grip1=rail+Y*.187;grip2=rail-Y*.187;
        box(back+Z*.471,{.131,.194,.238},214);
        box(back+Z*.747,{.164,.237,.04},54);
        box(back+Z*.79,{.162,.232,.018},216);
        for(int i=0;i<3;i++){
            V jar=back+V{.032*(i-1),.136*(i-1),.808};
            double h=i==0?.202:i==1?.135:.167;
            loft(jar,jar+Z*h,X,{{0,.05,.051},{.04,.06,.062},{.75,.058,.06},
                {.948,.024,.026},{1,.021,.022}},i==1?139:248,.04,12);
            cylinder(jar+Z*h,jar+Z*(h+.036),.031,64);
            if(i==0){
                box(jar+Z*(h+.047),{.079,.023,.013},106);
                seam(jar+X*.064+Z*(h+.043),jar+X*.041+Z*(h-.021),.009,82);
            }
        }
        // A cloth over the basket edge.
        for(int i=-5;i<=5;i++){
            double d=.245+.009*cos(i*3),drift=.016*sin(t+i*.22);
            V edge=back+V{.019*i,d,.823};
            cable(edge,edge+V{0,.023,-.094},edge+V{drift,.003,-.239+.023*sin(i)},.012,169+23*sin(i*3),4);
        }
    }

    // Skin a bent, counter-rotating torso to the hips and shoulders.
    void jacket(V hip,V top,V up,V f,V y,int type) {
        double cloth=type==3?227:type==0?226:251;
        ball(hip-up*.022,{.158,.204,.147},240,up,f,.62);
        loft(hip,top,f,{
            {-.112,.132,.173},{-.088,.148,.202},{-.02,.15,.209},{.062,.147,.217},
            {.109,.138,.198},{.19,.153,.209},{.222,.141,.201},{.33,.145,.195},
            {.455,.141,.2},{.619,.157,.211},{.727,.157,.221},{.794,.153,.217},
            {.85,.154,.223},{.93,.128,.221},{.994,.104,.206},
            {1.039,.09,.162},{1.072,.012,.015}
        },cloth,.97,32);
        // Yoke, sewn seams, placket, collar and work belt.
        auto stitch=[&](double t,double width,double depth,double radius,double gray){
            for(int i=0;i<28;i++){
                auto point=[&](double k){
                    double a=k*tau/28;
                    return hip+(top-hip)*t+f*(depth*cos(a))+y*(width*sin(a));
                };
                seam(point(i),point(i+1),radius,gray);
            }
        };
        stitch(.795,.223,.154,.005,cloth-51);
        stitch(.029,.215,.154,.005,cloth-61);
        if(type==0 || type==3 || type==2){
            for(int s:{1,-1}){
                V lower=hip+(top-hip)*.191-f*.155+y*(.065*s);
                V upper=top-f*.079+y*(.134*s);
                V mid=hip+(top-hip)*.693-f*.146+y*(.117*s);
                for(int j=-2;j<=2;j++){
                    V d=y*(.009*j);
                    seam(lower+d,mid+d,.008,253);
                    seam(mid+d,upper+d,.009,253);
                    seam(upper+d,top+f*.062+y*(.139*s)+d,.009,253);
                    seam(top+f*.062+y*(.139*s)+d,top+f*.141+y*(.103*s)-up*.167+d,.009,253);
                }
                V buckle=top+f*.146+y*(.101*s)-up*.17;
                seam(buckle-y*.028,buckle+y*.028,.012,78);
            }
            loft(hip,top,f,{{.026,.152,.218},{.088,.153,.221},{.094,.144,.211}},type==2?163:104,.31);
            V tab=hip+f*.155+up*.032;
            seam(tab-y*.034,tab+y*.034,.019,185);
        }else{
            seam(hip+up*.034+f*.154,top+f*.143-up*.093,.008,cloth-28);
            for(int i=1;i<=5;i++)ball(hip+(top-hip)*(.133*i)+f*.152,{.009,.008,.009},171);
            V pocket=top-y*.083+f*.137-up*.13;
            seam(pocket-y*.048,pocket+y*.048,.009,195);
            seam(pocket-y*.048,pocket-y*.048-up*.103,.004,216);
        }
        if(type==1 || type==4 || type==3){
            V side=hip+y*.211+up*.102;
            ball(side,{.057,.039,.087},103,up,f);
            seam(side+up*.082,side+up*.154,.009,67);
        }
    }

    Model(int phase,int type) {
        double t=phase*tau/10;
        bool kneel=type==2;
        double pitches[]={.417,.522,1.12,.273,.347,.167};
        double lean=pitches[type]+(kneel?.094*cos(t):type==4?.067*cos(2*t):type==5?.023*cos(2*t):.063*cos(2*t-.4));
        double yaw=(type==4?.352*sin(t):kneel?-.096+.083*sin(t):type==5?-.055:.07)+.104*cos(t);
        V horizontal=X*cos(yaw)+Y*sin(yaw),y=Z.cross(horizontal);
        V up=Z*cos(lean)+horizontal*sin(lean),f=y.cross(up);
        V hip=kneel ? V{-.037+.061*cos(t),.014*sin(t),.401-.009*cos(t)} :
                    V{-.018+.012*sin(2*t),.036*sin(t),.883-.023*cos(2*t)};
        V top=hip+up*.546;
        double complexion[]={139,186,165,167,122,208};
        double skin=complexion[type];
        // The sole stays fixed in world space for the loaded half of a stride.
        // During swing it lifts at the heel first and lands on the outer heel.
        for(int s:{1,-1}){
            V at=hip+Y*(s*.097)+X*(s*.023*cos(t));
            if(kneel){
                V knee{.172,s*.149,.104},ankle{-.241,s*.154,.23};
                if(s==1){
                    ankle={.181,.311,.089};knee={.37,.27,.4};
                    shoe(ankle,0,.346);
                }else shoe(ankle,1.391,-.103);
                leg(at,knee,ankle,type);
            }else{
                double a=((phase+(s<0?5:0))%10)/5.;
                double lift=max(0.,-sin(a*tau/2));
                double dx=a<=1?.28-.56*a:.28*cos(a*tau/2);
                double pitch=a<.2?-.105*(1.-5*a):a<.8?0.:a<1.2?.48*(a-.8)/.4:
                             .48-.602*(a-1.2)/.8;
                double toe=max(0.,.193*sin(pitch)+.088*(cos(pitch)-1));
                double height=.089+max(.106*lift,toe)+.014*max(0.,-pitch*7);
                V ankle{dx,s*(.105+.023*lift),height};
                shoe(ankle,pitch,s*.084);
                leg(at,bend(at,ankle,{1,.127*s,0},.413,.409),ankle,type);
            }
        }
        jacket(hip,top,up,f,y,type);
        double look=type==3?.367:type==5?.26:kneel?.247:.479;
        head(top,lean+look+.046*sin(t),type,skin,t);
        V grip1,grip2;
        switch(type){
            case 0:case 1:
                sweep(t,type==1,grip1,grip2);
                break;
            case 2:{
                grip1={.524,.238,.042};
                grip2={.79+.16*cos(t),-.15+.11*sin(t),.094};
                V p=grip2-Z*.06;
                for(double d:{-.064,0.,.064}) ball(p+X*d,{.089,.122,.036},237,Z,X,1.5);
                seam(p-X*.064+Z*.033,p+X*.064+Z*.033,.021,104);
                break;
            }
            case 3:polisher(t,grip1,grip2);break;
            case 4:mop(t,grip1,grip2);break;
            case 5:cart(t,grip1,grip2);break;
        }
        double swing=type==2?.025*cos(t):.025*sin(t);
        arm(top+y*.188-up*(.026+swing),grip1,1,skin,type);
        arm(top-y*.188-up*(.026-swing),grip2,-1,skin,type);
        // Fit the uniforms across builds. Floor tools keep their real dimensions.
        double heights[]={.018,-.061,-.016,.035,-.055,.052};
        double widths[]={1.,.891,.938,1.112,.956,1.013};
        for(auto &v:pts){
            double amount=clamp((v.p.z-.68)*1.43,0.,1.);
            amount*=amount*(3.-2.*amount);
            v.p.z+=amount*heights[type];
            v.p.y*=1+amount*(widths[type]-1);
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
constexpr int samples=96;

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
        constexpr int W=128*ratio,H=136*ratio,SS=ratio==1?4:2;
        double turn=tau*col/24,c=cos(turn),s=sin(turn);
        V lateral{c,-s,0},front{s,c,0};
        V screenDown=front*.788-Z*.616,eye=front*.616+Z*.788;
        V sun=(Z-lateral*.64-front*.36).unit();
        double scale=40*SS*ratio;
        Camera cam={lateral*scale,screenDown*scale,eye,{64*ratio*SS-.5,72*ratio*SS-.5,0}};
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
            V p=lateral*(((x+.5)/ratio-64)/40)+front*(((y+.5)/ratio-72)/(40*.788));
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
        for(int i=0;i<3;i++)blur(far,4*ratio);
        for(int y=0;y<H;y++){
            for(int x=0;x<W;x++){
                double fade=clamp((min({x,y,W-1-x,H-1-y})/double(ratio)-1.)*.045,0.,1.);
                fade=fade*fade*(3-2*fade);
                double floorAlpha=clamp((far[y*W+x]*.344+close[y*W+x]*.53-.009)*fade,0.,1.);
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
                    double bounce=.082+.135*(1-n.z)*(.52+.48*min(1.,f.p.z*2));
                    double mood=sqrt(bounce*.72+.804*illuminance+.078*visibility);
                    double v=f.shade*mood+min(1.,(255-f.shade)/170)*24*illuminance*illuminance;
                    // Fine grain on bright cotton and matte equipment.
                    if(f.shade>205){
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
    const char *files[]={"sweep.webp","blade.webp","scrub.webp","buffer.webp","mop.webp","trolley.webp"};
    int first=argc>1?atoi(argv[1]):0,last=argc>1?first+1:6;
    if(first<0 || first>=6)return 1;
    for(int i=first;i<last;i++) {
        int w=24*128,h=10*136;
        vector<unsigned char> bytes(w*h*4);
        vector<thread> workers;
        for(int j=0;j<10;j++)workers.emplace_back([&,j]{
            Scene scene(j,i);
            for(int k=0;k<24;k++)
                scene.render(k,bytes.data()+4*(w*j*136+k*128),w);
        });
        for(auto &t:workers)t.join();
        uint8_t* webp=nullptr;
        size_t size=WebPEncodeRGBA(bytes.data(),w,h,w*4,93,&webp);
        FILE *file=fopen(files[i],"wb");
        if(!file || !size)return 1;
        fwrite(webp,1,size,file);
        WebPFree(webp);
        fclose(file);
        fprintf(stderr,"%s - %zu bytes\n",files[i],size);
    }
}
