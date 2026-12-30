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
    @Override public void onReceive(Context c,Intent intent){
        if("app.lj.REFRESH".equals(intent.getAction())){
            onUpdate(c,AppWidgetManager.getInstance(c),ids(c));
        }else if("app.lj.ROLLOVER".equals(intent.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())){
            render(c,cached(c),"Couldn’t refresh");
            onUpdate(c,AppWidgetManager.getInstance(c),ids(c));
        } else super.onReceive(c,intent);
    }
    @Override public void onAppWidgetOptionsChanged(Context c,AppWidgetManager m,int id,android.os.Bundle options){
        render(c,cached(c),"Pair LJ Today");
    }
    @Override public void onUpdate(Context c, AppWidgetManager m,int[] ids){
        register(c);
        PendingResult result=goAsync();
        queue.execute(()->{try{refresh(c,key(c));}finally{result.finish();}});
    }
    static void register(Context c){
        if(key(c).isEmpty())return;
        com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token->{
            android.content.SharedPreferences prefs=c.getSharedPreferences("lj",0);
            if(!token.equals(prefs.getString("push",""))){
                prefs.edit().putString("push",token).apply();
                RefreshService.request(c);
            }
        });
    }
    static JSONObject load(Context c,String key) throws Exception {
        HttpURLConnection h=(HttpURLConnection)new URL(BuildConfig.URL).openConnection();
        try {
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(3000);h.setReadTimeout(5000);
            h.setRequestMethod("POST");h.setDoOutput(true);
            h.setRequestProperty("Authorization","Bearer "+BuildConfig.ANON);
            h.setRequestProperty("Content-Type","application/json");
            try(OutputStream stream=h.getOutputStream()){
                JSONObject request=new JSONObject().put("action","week").put("key",key);
                String push=c.getSharedPreferences("lj",0).getString("push","");
                if(!push.isEmpty())request.put("push",push);
                stream.write(request.toString().getBytes("UTF-8"));
            }
            if(h.getResponseCode()==403) throw new SecurityException();
            try(BufferedReader r=new BufferedReader(new InputStreamReader(h.getInputStream(),"UTF-8"))){
                return new JSONObject(r.readLine());
            }
        } finally {h.disconnect();}
    }
    static JSONObject cached(Context c){
        try{return new JSONObject(c.getSharedPreferences("lj",0).getString("forecast",""));}
        catch(Exception e){return null;}
    }
    static synchronized String refresh(Context c,String key){
        JSONObject data=null;
        String note="Pair LJ Today";
        android.content.SharedPreferences prefs=c.getSharedPreferences("lj",0);
        if(!key.isEmpty())try{
            data=load(c,key);
            prefs.edit().putString("key",key).putString("forecast",data.toString()).apply();
            register(c);
        }catch(SecurityException e){
            if(key.equals(key(c)))prefs.edit().remove("forecast").apply();
            note="Check widget key";
        }catch(Exception e){note="Couldn’t refresh";}
        if(key.equals(key(c)))render(c,data==null?cached(c):data,note);
        return data==null?note:"Paired. Hold your home screen, choose Widgets, then LJ Today (4 × 4).";
    }
    static PendingIntent tap(Context c,String day){
        Intent intent=day==null?new Intent(c,Setup.class):new Intent(c,OpenCalendar.class).setData(Uri.parse(OpenCalendar.HOME+"?ljDay="+day));
        return PendingIntent.getActivity(c,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    static void render(Context c,JSONObject data,String note){
        AppWidgetManager manager=AppWidgetManager.getInstance(c);
        JSONObject week=null;
        long now=System.currentTimeMillis();
        if(data!=null){
            long cutoff=data.optLong("rollover")*1000L;
            if(now<cutoff){
                week=data.optJSONObject("week");
                if(data.has("next")&&ids(c).length>0){
                    Intent intent=new Intent(c,Today.class).setAction("app.lj.ROLLOVER");
                    PendingIntent pending=PendingIntent.getBroadcast(c,1,intent,PendingIntent.FLAG_IMMUTABLE);
                    c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,cutoff,pending);
                }
            }else if(now-cutoff<86400000L)week=data.optJSONObject("next");
        }
        String today=java.time.LocalDate.now(java.time.ZoneId.of("Australia/Melbourne")).toString();
        for(int id:ids(c)){
            RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.today);
            v.removeAllViews(R.id.days);
            Intent refresh=new Intent(c,Today.class).setAction("app.lj.REFRESH");
            v.setOnClickPendingIntent(R.id.refresh,PendingIntent.getBroadcast(c,2,refresh,PendingIntent.FLAG_IMMUTABLE));
            if("Couldn’t refresh".equals(note))v.setTextViewText(R.id.refresh,"! ↻");
            v.setOnClickPendingIntent(R.id.card,tap(c,week==null?null:today));
            if(week==null){v.setTextViewText(R.id.note,note);}
            else{
                v.setViewVisibility(R.id.note,8);
                v.setTextViewText(R.id.date,week.optString("label"));
                JSONArray days=week.optJSONArray("days");
                boolean landscape=c.getResources().getConfiguration().orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE;
                int height=manager.getAppWidgetOptions(id).getInt(landscape?AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT:AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,260);
                float font=c.getResources().getConfiguration().fontScale;
                int extra=Math.max(0,(int)(((height-58)/font-7*28)/20));
                int[] slots={1,1,1,1,1,1,1};
                int first=0;
                for(int i=0;i<7;i++)if(today.equals(days.optJSONObject(i).optString("iso")))first=i;
                for(int n=2;n<=3;n++)for(int i=0;i<7 && extra>0;i++){
                    int j=(i+first)%7;
                    if(days.optJSONObject(j).optJSONArray("items").length()>=n){slots[j]++;extra--;}
                }
                for(int i=0;i<7;i++){
                    JSONObject day=days.optJSONObject(i);
                    RemoteViews row=new RemoteViews(c.getPackageName(),R.layout.day);
                    String iso=day.optString("iso");
                    row.setTextViewText(R.id.day,day.optString("label"));
                    row.setOnClickPendingIntent(R.id.row,tap(c,iso));
                    if(today.equals(iso)){
                        row.setInt(R.id.row,"setBackgroundResource",R.drawable.highlight);
                        row.setTextColor(R.id.day,Color.parseColor("#FF89A3"));
                    }
                    int hidden=day.optInt("count")-slots[i];
                    if(hidden>0)row.setTextViewText(R.id.more,"+"+hidden);
                    else row.setViewVisibility(R.id.more,8);
                    row.removeAllViews(R.id.items);
                    for(int j=0;j<slots[i];j++){
                        JSONObject plan=day.optJSONArray("items").optJSONObject(j);
                        RemoteViews line=new RemoteViews(c.getPackageName(),R.layout.item);
                        int color=plan==null?0:Color.parseColor("Together".equals(plan.optString("owner"))?"#D991A7":"Lee".equals(plan.optString("owner"))?"#FF974F":"#B28AFF");
                        line.setInt(R.id.stripe,"setBackgroundColor",color);
                        line.setTextViewText(R.id.title,plan==null?"—":plan.optString("title"));
                        line.setTextViewText(R.id.time,plan==null?"":plan.optString("time"));
                        line.setTextColor(R.id.time,color);
                        row.addView(R.id.items,line);
                    }
                    v.addView(R.id.days,row);
                }
            }
            manager.updateAppWidget(id,v);
        }
    }
}
