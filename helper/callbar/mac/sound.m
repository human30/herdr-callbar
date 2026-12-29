// Callbar's sound on a Mac: the helper's page in a web view that nobody sees. There is no window
// to find and no Dock icon. It ends with the helper, or when another page takes over the sound.
// Usage: Callbar.app --args <file that holds the page's address>
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Sound : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler>
@end

@implementation Sound {
  NSURL *_page;
  NSWindow *_window;
  WKWebView *_view;
  id _awake;
}

- (void)applicationDidFinishLaunching:(NSNotification *)note {
  NSString *file = NSProcessInfo.processInfo.arguments.lastObject;
  NSString *address = [NSString stringWithContentsOfFile:file encoding:NSUTF8StringEncoding error:nil];
  address = [address stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  _page = address.length ? [NSURL URLWithString:address] : nil;
  if (![_page.host isEqualToString:@"127.0.0.1"]) {
    [NSApp terminate:nil];
    return;
  }
  // Without this macOS slows down a program that shows nothing.
  _awake = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep
                                                        reason:@"Carries the sound of a call"];

  WKWebViewConfiguration *setup = [WKWebViewConfiguration new];
  setup.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
  setup.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  [setup.userContentController addScriptMessageHandler:self name:@"callbar"];
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 140000
  if (@available(macOS 14, *)) setup.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
#endif
#ifdef CALLBAR_TEST
  [self pretend:setup];
#endif

  // WebKit puts a page to sleep that is in no window, so there is one: a single clear point.
  NSRect point = NSMakeRect(0, 0, 1, 1);
  _window = [[NSWindow alloc] initWithContentRect:point styleMask:NSWindowStyleMaskBorderless
                                          backing:NSBackingStoreBuffered defer:NO];
  _window.opaque = NO;
  _window.backgroundColor = NSColor.clearColor;
  _window.alphaValue = 0.01;
  _window.hasShadow = NO;
  _window.ignoresMouseEvents = YES;
  _window.level = NSStatusWindowLevel;
  _window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary |
                               NSWindowCollectionBehaviorIgnoresCycle | NSWindowCollectionBehaviorFullScreenAuxiliary;
  _view = [[WKWebView alloc] initWithFrame:point configuration:setup];
  _view.navigationDelegate = self;
  _view.UIDelegate = self;
  _window.contentView = _view;
  [_window orderFrontRegardless];
  [_view loadRequest:[NSURLRequest requestWithURL:_page]];
}

- (BOOL)isOurs:(NSString *)host port:(NSInteger)port {
  return [host isEqualToString:_page.host] && port == _page.port.integerValue;
}

// The page says that it is no longer needed.
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
  if ([message.body isEqual:@"over"]) [NSApp terminate:nil];
#ifdef CALLBAR_TEST
  puts([[message.body description] UTF8String]);
  fflush(stdout);
#endif
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
  NSURL *to = action.request.URL;
  decide([self isOurs:to.host port:to.port.integerValue] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
  [NSApp terminate:nil];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
  [NSApp terminate:nil];
}

// macOS has asked the user by now. WebKit would ask once more, in a window that nobody sees.
- (void)webView:(WKWebView *)view requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type
    decisionHandler:(void (^)(WKPermissionDecision))decide API_AVAILABLE(macos(12.0)) {
  BOOL fine = type == WKMediaCaptureTypeMicrophone && [self isOurs:origin.host port:origin.port];
  decide(fine ? WKPermissionDecisionGrant : WKPermissionDecisionDeny);
}

#ifdef CALLBAR_TEST
// For the tests only: WebKit's own made-up microphone, and a script that looks at the page.
- (void)pretend:(WKWebViewConfiguration *)setup {
  [setup.preferences setValue:@YES forKey:@"mockCaptureDevicesEnabled"];
  NSString *script = [NSString stringWithContentsOfFile:NSProcessInfo.processInfo.environment[@"CALLBAR_SCRIPT"]
                                               encoding:NSUTF8StringEncoding error:nil];
  [setup.userContentController addUserScript:[[WKUserScript alloc] initWithSource:script ?: @""
      injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
}
#endif

@end

int main(void) {
  @autoreleasepool {
    Sound *sound = [Sound new];
    NSApplication.sharedApplication.delegate = sound;
    [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    [NSApp run];
  }
  return 0;
}
