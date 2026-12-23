require 'xcodeproj'
p=Xcodeproj::Project.new('LJToday.xcodeproj')
app=p.new_target(:application,'LJToday',:ios,'17.0')
widget=p.new_target(:app_extension,'Today',:ios,'17.0')
shared=p.new_file('Shared.swift')
[app,widget].each do |t|
  ext=t==widget
  t.add_file_references([shared,p.new_file(ext ? 'Today.swift' : 'App.swift')])
  t.build_configurations.each do |c|
    c.build_settings.merge!({'SWIFT_VERSION'=>'5.0','PRODUCT_BUNDLE_IDENTIFIER'=>'app.lj.today'+(ext ? '.widget' : ''),'CODE_SIGN_ENTITLEMENTS'=>'Shared.entitlements','GENERATE_INFOPLIST_FILE'=>'YES','INFOPLIST_KEY_CFBundleDisplayName'=>'LJ Today','MARKETING_VERSION'=>'1.0','CURRENT_PROJECT_VERSION'=>'1','TARGETED_DEVICE_FAMILY'=>'1','IPHONEOS_DEPLOYMENT_TARGET'=>'17.0'})
    if ext
      c.build_settings['INFOPLIST_FILE']='Widget.plist'
      c.build_settings['SKIP_INSTALL']='YES'
      c.build_settings['APPLICATION_EXTENSION_API_ONLY']='YES'
    else
      c.build_settings['INFOPLIST_FILE']='App.plist'
      c.build_settings['INFOPLIST_KEY_UILaunchScreen_Generation']='YES'
      c.build_settings['INFOPLIST_KEY_UIApplicationSceneManifest_Generation']='YES'
    end
  end
end
app.add_dependency(widget)
phase=app.new_copy_files_build_phase('Embed Extensions')
phase.dst_subfolder_spec='13'
phase.add_file_reference(widget.product_reference)
p.save
