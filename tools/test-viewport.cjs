// For isolated packaged-app tests only. macOS may constrain a window after
// setContentSize returns, especially at startup or on a virtual display.
'use strict';
module.exports=async function testViewport(app,page,width,height){
  const win=await app.browserWindow(page);
  const matches=([w,h])=>Math.abs(innerWidth-w)<3&&Math.abs(innerHeight-h)<3;
  try{
    await win.evaluate((window,[w,h])=>{
      window.webContents.disableDeviceEmulation();
      window.setContentSize(w,h);
    },[width,height]);
    // Wait for the renderer, not the immediate (possibly provisional) bounds.
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const [w,h]=await page.evaluate(()=>[innerWidth,innerHeight]);
    if(Math.abs(w-width)>2 || Math.abs(h-height)>2){
      console.log('Native viewport',w,h,'testing layout at',width,height);
      await win.evaluate((window,size)=>{
        window.webContents.enableDeviceEmulation({
          screenPosition:'desktop',screenSize:size,viewSize:size,scale:1
        });
      },{width,height});
    }
    await page.waitForFunction(matches,[width,height],{timeout:6500});
  }finally{await win.dispose();}
};
