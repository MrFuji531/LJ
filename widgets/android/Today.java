package app.lj.today;
import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;
import android.graphics.Color;
import android.net.Uri;
import org.json.*;
import java.net.*;
import java.io.*;
import java.util.concurrent.Executors;

public class Today extends AppWidgetProvider {
    static final java.util.concurrent.ExecutorService queue=Executors.newSingleThreadExecutor();
    static String key(Context c){return c.getSharedPreferences("lj",0).getString("key","");}
    static int[] ids(Context c){return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,Today.class));}
    @Override public void onUpdate(Context c, AppWidgetManager m,int[] ids){
        PendingResult result=goAsync();
        queue.execute(()->{try{refresh(c,key(c));}finally{result.finish();}});
    }
    static JSONObject load(String key) throws Exception {
        HttpURLConnection h=(HttpURLConnection)new URL(Config.URL).openConnection();
        try {
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(3000);h.setReadTimeout(5000);
            h.setRequestMethod("POST");h.setDoOutput(true);
            h.setRequestProperty("Authorization","Bearer "+Config.ANON);
            h.setRequestProperty("Content-Type","application/json");
            try(OutputStream stream=h.getOutputStream()){
                stream.write(new JSONObject().put("action","today").put("key",key).toString().getBytes("UTF-8"));
            }
            if(h.getResponseCode()==403) throw new SecurityException();
            try(BufferedReader r=new BufferedReader(new InputStreamReader(h.getInputStream(),"UTF-8"))){
                return new JSONObject(r.readLine());
            }
        } finally {h.disconnect();}
    }
    static String refresh(Context c,String key){
        JSONObject day=null;
        String message="Pair LJ Today";
        if(!key.isEmpty())try{day=load(key);message="No plans today";}
        catch(SecurityException e){message="Check widget key";}
        catch(Exception e){message="Couldn’t refresh";}
        if(day!=null)c.getSharedPreferences("lj",0).edit().putString("key",key).apply();
        if(key.equals(key(c)))render(c,day,message);
        return day==null?message:"Paired. Hold your home screen, choose Widgets, then LJ Today.";
    }
    static void render(Context c,JSONObject day,String message){
        RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.today);
        int[] times={R.id.time0,R.id.time1,R.id.time2}, plans={R.id.plan0,R.id.plan1,R.id.plan2}, owners={R.id.owner0,R.id.owner1,R.id.owner2};
        int count=day==null?0:day.optInt("count");
        if(day!=null)v.setTextViewText(R.id.date,day.optString("date")+(count>3?"  +"+(count-3):""));
        for(int i=0;i<3;i++){
            JSONObject item=i<count?day.optJSONArray("items").optJSONObject(i):null;
            String who=item==null?"":item.optString("owner");
            int color=Color.parseColor(who.equals("Lee")?"#FF974F":"#B28AFF");
            v.setTextViewText(times[i],item==null?"":"▏"+item.optString("time"));
            v.setTextColor(times[i],color);
            v.setTextViewText(plans[i],item==null?(i==0?message:""):item.optString("title"));
            v.setTextViewText(owners[i],who);
            v.setTextColor(owners[i],color);
        }
        Intent tap=day==null?new Intent(c,Setup.class):new Intent(Intent.ACTION_VIEW,Uri.parse("https://mrfuji531.github.io/LJ/"));
        v.setOnClickPendingIntent(R.id.card,PendingIntent.getActivity(c,0,tap,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
        AppWidgetManager.getInstance(c).updateAppWidget(ids(c),v);
    }
}
