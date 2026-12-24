package app.lj.today;

import android.content.Context;
import androidx.work.*;
import com.google.firebase.messaging.*;

public final class RefreshService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage message) {
        if ("calendar".equals(message.getData().get("refresh"))) request(this);
    }
    @Override public void onDeletedMessages() { request(this); }
    @Override public void onNewToken(String token) {
        getSharedPreferences("lj",0).edit().putString("push",token).apply();
        request(this);
    }

    static void request(Context context) {
        if(Today.key(context).isEmpty())return;
        OneTimeWorkRequest.Builder job=new OneTimeWorkRequest.Builder(Update.class)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build());
        if(android.os.Build.VERSION.SDK_INT>=31)job.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST);
        WorkManager.getInstance(context).enqueueUniqueWork("lj-refresh",ExistingWorkPolicy.REPLACE,job.build());
    }
    public static final class Update extends Worker {
        public Update(Context c,WorkerParameters params){super(c,params);}
        @Override public Result doWork(){
            Context c=getApplicationContext();
            if(!Today.key(c).isEmpty() && Today.refresh(c,Today.key(c)).equals("Couldn’t refresh") && getRunAttemptCount()<3)return Result.retry();
            return Result.success();
        }
    }
}
