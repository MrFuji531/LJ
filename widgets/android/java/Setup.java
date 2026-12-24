package app.lj.today;
import android.app.*;
import android.widget.*;
import android.os.Bundle;
public class Setup extends Activity {
    public void onCreate(Bundle state){
        super.onCreate(state);
        Today.register(this);
        getWindow().addFlags(8192);
        LinearLayout page=new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);page.setPadding(56,160,56,56);page.setBackgroundColor(0xff140e11);
        TextView title=new TextView(this);title.setText("LJ Today");title.setTextSize(30);title.setTextColor(0xffb28aff);
        TextView note=new TextView(this);note.setTextSize(17);
        note.setText(Today.key(this).isEmpty()?"In LJ, open Settings → LJ Today widget. Create and copy your private key.":"Paired. Hold your home screen and choose Widgets → LJ Today (4 × 4).");
        EditText input=new EditText(this);input.setHint("Private widget key");input.setInputType(129);
        Button save=new Button(this);save.setText("Pair or refresh");
        save.setOnClickListener(view->{
            String text=input.getText().toString().trim();
            String key=text.isEmpty()?Today.key(this):text;
            if(key.isEmpty()){note.setText("Paste your widget key first.");return;}
            save.setEnabled(false);note.setText("Checking…");
            Today.queue.execute(()->{
                String status=Today.refresh(this,key);
                runOnUiThread(()->{note.setText(status);input.setText("");save.setEnabled(true);});
            });
        });
        page.addView(title);page.addView(note);page.addView(input);page.addView(save);setContentView(page);
    }
}
