package app.lj.today;

import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.Bundle;

/** Resolve at tap time so installing or removing the saved app takes effect immediately. */
public final class OpenCalendar extends Activity {
    static final String HOME="https://mrfuji531.github.io/LJ/";

    static ComponentName installed(PackageManager pm,Intent link) {
        int flags=PackageManager.GET_META_DATA | PackageManager.GET_RESOLVED_FILTER;
        for(ResolveInfo match:pm.queryIntentActivities(link,flags)){
            ActivityInfo a=match.activityInfo;
            if(a==null || !a.exported)continue;
            Bundle meta=a.applicationInfo.metaData;
            String start=meta==null?null:meta.getString("org.chromium.webapk.shell_apk.startUrl");
            boolean exact=start!=null && HOME.equals(Uri.parse(start).buildUpon().clearQuery().fragment(null).build().toString());
            // Other WebAPK hosts may only expose their URL filter.
            IntentFilter f=match.filter;
            boolean scoped=false;
            if(f!=null && f.countDataAuthorities()==1 &&
                "mrfuji531.github.io".equals(f.getDataAuthority(0).getHost())){
                for(int i=0;i<f.countDataPaths();i++){
                    if("/LJ/".equals(f.getDataPath(i).getPath()))scoped=true;
                }
            }
            if(exact || scoped)return new ComponentName(a.packageName,a.name);
        }
        return null;
    }

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        try{
            Uri url=getIntent().getData();
            if(url==null || !HOME.equals(url.buildUpon().clearQuery().fragment(null).build().toString()))return;
            Intent link=new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ComponentName app=installed(getPackageManager(),link);
            if(app!=null){
                try{ startActivity(new Intent(link).setComponent(app)); return; }
                catch(ActivityNotFoundException | SecurityException ignored){ }
            }
            startActivity(link);
        }catch(ActivityNotFoundException | SecurityException unavailable){
            startActivity(new Intent(this,Setup.class));
        }finally{finish();}
    }
}
