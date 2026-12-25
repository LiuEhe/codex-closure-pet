#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>
#include <unistd.h>

// Only created following explicit confirmation. Sparkle handles authorization,
// replacement and relaunch of the parent app, not the command-line helper.
@interface Driver : NSObject <SPUUserDriver, SPUUpdaterDelegate>
@property(copy) NSString *base;
@property(copy) NSString *version;
@property(strong) SPUUpdater *updater;
@end

@implementation Driver
- (NSString *)feedURLStringForUpdater:(SPUUpdater *)updater {
    return [self.base stringByAppendingString:@"/appcast.xml"];
}
- (void)showUpdatePermissionRequest:(SPUUpdatePermissionRequest *)request reply:(void (^)(SUUpdatePermissionResponse *))reply {
    reply([[SUUpdatePermissionResponse alloc] initWithAutomaticUpdateChecks:NO sendSystemProfile:NO]);
}
- (void)showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:(void (^)(SPUUserUpdateChoice))reply {
    if (![item.versionString isEqual:self.version] ||
        ![item.fileURL.absoluteString isEqual:[self.base stringByAppendingString:@"/update.dmg"]]) exit(4);
    reply(SPUUserUpdateChoiceInstall);
}
- (void)showReadyToInstallAndRelaunch:(void (^)(SPUUserUpdateChoice))reply { reply(SPUUserUpdateChoiceInstall); }
- (void)showUpdateNotFoundWithError:(NSError *)error acknowledgement:(void (^)(void))ack { exit(5); }
- (void)showUpdaterError:(NSError *)error acknowledgement:(void (^)(void))ack { exit(6); }
- (void)showUpdateInstalledAndRelaunched:(BOOL)relaunched acknowledgement:(void (^)(void))ack { exit(relaunched ? 0 : 7); }
- (void)showInstallingUpdateWithApplicationTerminated:(BOOL)terminated retryTerminatingApplication:(void (^)(void))retry {}
- (void)showUserInitiatedUpdateCheckWithCancellation:(void (^)(void))cancel {}
- (void)showUpdateReleaseNotesWithDownloadData:(SPUDownloadData *)data {}
- (void)showUpdateReleaseNotesFailedToDownloadWithError:(NSError *)error {}
- (void)showDownloadInitiatedWithCancellation:(void (^)(void))cancel {}
- (void)showDownloadDidReceiveExpectedContentLength:(uint64_t)length {}
- (void)showDownloadDidReceiveDataOfLength:(uint64_t)length {}
- (void)showDownloadDidStartExtractingUpdate {}
- (void)showExtractionReceivedProgress:(double)progress {}
- (void)dismissUpdateInstallation {}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        NSRunningApplication *parent = [NSRunningApplication runningApplicationWithProcessIdentifier:getppid()];
        if (![parent.bundleIdentifier isEqual:@"io.codexclosurepet.desktop"]) return 1;
        NSBundle *host = [NSBundle bundleWithURL:parent.bundleURL];
        if (!host || ![[host.resourcePath stringByAppendingPathComponent:@"PetUpdate"] isEqual:
                         NSProcessInfo.processInfo.arguments.firstObject]) return 1;

        NSData *input = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
        NSDictionary *args = [NSJSONSerialization JSONObjectWithData:input options:0 error:nil];
        int port = [args[@"port"] intValue];
        if (port < 1 || port > 65535 || [args[@"token"] length] != 64) return 2;
        Driver *driver = [Driver new];
        driver.base = [NSString stringWithFormat:@"http://127.0.0.1:%d", port];
        driver.version = args[@"version"];
        driver.updater = [[SPUUpdater alloc] initWithHostBundle:host applicationBundle:host userDriver:driver delegate:driver];
        driver.updater.httpHeaders = @{@"Authorization":[@"Bearer " stringByAppendingString:args[@"token"]]};
        if (![driver.updater startUpdater:nil]) return 3;
        [driver.updater checkForUpdates];
        [NSApp run];
        (void)driver.updater;
    }
    return 8;
}
