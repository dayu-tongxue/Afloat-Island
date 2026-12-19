use std::sync::atomic::{AtomicBool,Ordering};
use tauri::{http::{Request,Response,StatusCode},Manager,UriSchemeContext,WebviewWindow,Wry};
use webview2_com::{NavigationStartingEventHandler,take_pwstr};

const CSP:&str="sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; webrtc 'block'";
static GUARDED:AtomicBool=AtomicBool::new(false);

pub fn guard(window:&WebviewWindow){
    let _=window.with_webview(|webview|unsafe{
        let Ok(core)=webview.controller().CoreWebView2() else{return;};
        if let Ok(settings) = core.Settings() {
            let _ = settings.SetAreDefaultContextMenusEnabled(false);
        }
        let handler=NavigationStartingEventHandler::create(Box::new(|_,args|{
            if let Some(args)=args{
                let mut uri=Default::default();
                let allowed=args.Uri(&mut uri).is_ok() && permitted(&take_pwstr(uri));
                if !allowed{args.SetCancel(true)?;}
            }
            Ok(())
        }));
        let mut token=0;
        if core.add_FrameNavigationStarting(&handler,&mut token).is_ok(){GUARDED.store(true,Ordering::Release);}
    });
}
fn permitted(uri:&str)->bool{
    if uri=="about:blank"{return true;}
    url::Url::parse(uri).is_ok_and(|u|u.scheme()=="http"&&u.host_str()==Some("island-page.localhost")
        &&u.port().is_none()&&u.username().is_empty()&&u.password().is_none()
        &&u.path().starts_with("/page/"))
}


// Applied only after the local page has been validated and loaded.
pub(crate) fn desktop_scrollbars(html: String) -> String {
    let css=include_str!("../../src/scrollbar.css");
    let script=include_str!("../../src/scrollFade.js").replace("export function attachScrollFade", "function attachScrollFade");
    let style=format!("<style>{css} .link-content ul[data-fade] {{ mask-image:none !important; }} .historyScroll:not([data-fade-bottom]) {{ mask-image:none !important; }} .historyScroll[data-fade-bottom] {{ mask-image:linear-gradient(#000 calc(100% - var(--list-fade-depth)),transparent),linear-gradient(#000,#000); }}</style>");
    let boot=format!("<script>(()=>{{{script}\n const start=()=>attachScrollFade(document.body, 'main,.link-content,.historyScroll,.phoneTransferContent,textarea'); if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{{once:true}});else start();}})();</script>");
    format!("{html}{style}{boot}")
}

pub fn response(ctx:UriSchemeContext<'_,Wry>,request:Request<Vec<u8>>)->Response<Vec<u8>>{
    let load=||{
        if !GUARDED.load(Ordering::Acquire)||ctx.webview_label()!="main"||request.method()!=tauri::http::Method::GET{return None;}
        let id=request.uri().path().strip_prefix("/page/")?;
        if id.contains('/') {return None;}
        let window=ctx.app_handle().get_webview_window("main")?;
        window.try_state::<crate::plugins::PluginStore>()?.external_page(id)
    };
    let (status,body)=match load(){
        Some(html)=>(StatusCode::OK,desktop_scrollbars(format!("<!doctype html><meta charset=utf-8><script>{}</script>{html}",include_str!("page_plugin_bridge.js")))),
        None=>(StatusCode::NOT_FOUND,"插件页面不可用。".into()),
    };
    Response::builder().status(status).header("Content-Type","text/html; charset=utf-8")
        .header("Content-Security-Policy",CSP).header("X-DNS-Prefetch-Control","off")
        .header("Cache-Control","no-store").body(body.into_bytes()).unwrap()
}

#[cfg(test)]
mod tests{
    use super::permitted;
    #[test]
    fn frame_navigation_is_local_only(){
        assert!(permitted("http://island-page.localhost/page/acme.timer?version=1.0.0"));
        for value in ["https://example.com","http://ipc.localhost/page/x","http://island-page.localhost.example.com/page/x","http://island-page.localhost:3000/page/x","http://user@island-page.localhost/page/x","file:///C:/secret.txt","data:text/html,hello"]{
            assert!(!permitted(value),"{value}");
        }
    }
}
