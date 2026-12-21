using System.Runtime.ExceptionServices;
using System.Text;

namespace DfoServer.Infrastructure;

// 每个文件一个写入器和固定缓冲；没有逐条任务或待写消息队列。
internal sealed class BufferedLogFile : IDisposable
{
    readonly object gate = new();
    readonly Func<Stream> open;
    readonly Action<Exception> onFailure;
    readonly TimeSpan interval;
    readonly string? filePath;
    readonly long maxFileBytes;
    readonly int retainedFiles;
    StreamWriter? writer;
    Timer? timer;
    Exception? failure;
    bool dirty;
    bool disposed;
    long writtenBytes;

    // 默认 64MB × 5 份：容器内自轮转，不依赖宿主机 logrotate。
    internal const long DefaultMaxBytes = 64L * 1024 * 1024;
    internal const int DefaultRetainedFiles = 5;

    public BufferedLogFile(string path, Action<Exception> onFailure) :
        this(() =>
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
            return new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.Read, 32768);
        }, onFailure, TimeSpan.FromSeconds(1), path, DefaultMaxBytes, DefaultRetainedFiles) { }

    internal BufferedLogFile(Func<Stream> open, Action<Exception> onFailure, TimeSpan interval,
        string? path = null, long maxBytes = 0, int retainedFiles = 0)
    {
        if (interval <= TimeSpan.Zero)
            throw new ArgumentOutOfRangeException(nameof(interval));
        if (maxBytes < 0 || retainedFiles < 0)
            throw new ArgumentOutOfRangeException(nameof(maxBytes));
        this.open = open;
        this.onFailure = onFailure;
        this.interval = interval;
        filePath = path;
        maxFileBytes = maxBytes;
        this.retainedFiles = retainedFiles;
    }

    public void Append(string text)
    {
        Exception? error = null;
        lock (gate)
        {
            ObjectDisposedException.ThrowIf(disposed, this);
            if (failure is not null)
                ExceptionDispatchInfo.Throw(failure);
            try
            {
                if (writer is null)
                {
                    writer = new StreamWriter(open(), new UTF8Encoding(false), 16384);
                    timer = new Timer(_ => FlushFromTimer(), null, interval, interval);
                    writtenBytes = filePath is null ? 0 : new FileInfo(filePath).Length;
                }
                int textBytes = Encoding.UTF8.GetByteCount(text);
                if (filePath is not null && maxFileBytes > 0 && retainedFiles > 0 && writtenBytes > 0 && writtenBytes + textBytes > maxFileBytes)
                {
                    Rotate();
                    writer = new StreamWriter(open(), new UTF8Encoding(false), 16384);
                    timer = new Timer(_ => FlushFromTimer(), null, interval, interval);
                }
                writer.Write(text);
                writtenBytes += textBytes;
                dirty = true;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                error = Fail(ex);
            }
        }
        if (error is not null)
        {
            ReportFailure(error);
            ExceptionDispatchInfo.Throw(error);
        }
    }

    public void Flush()
    {
        Exception? error = null;
        lock (gate)
        {
            ObjectDisposedException.ThrowIf(disposed, this);
            if (failure is not null)
                ExceptionDispatchInfo.Throw(failure);
            try { FlushWriter(); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { error = Fail(ex); }
        }
        if (error is not null)
        {
            ReportFailure(error);
            ExceptionDispatchInfo.Throw(error);
        }
    }

    void FlushFromTimer()
    {
        Exception? error = null;
        lock (gate)
        {
            if (disposed || failure is not null)
                return;
            try { FlushWriter(); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { error = Fail(ex); }
        }
        if (error is not null)
            ReportFailure(error);
    }

    void ReportFailure(Exception error)
    {
        try { onFailure(error); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ObjectDisposedException) { }
    }

    void Rotate()
    {
        // 先确保当前缓冲完整落盘，再关闭句柄，避免轮转截断正在写的记录。
        FlushWriter();
        timer?.Dispose();
        timer = null;
        writer?.Dispose();
        writer = null;
        string path = filePath!;
        for (int i = retainedFiles - 1; i >= 1; i--)
        {
            string source = i == 1 ? path : path + "." + (i - 1);
            string destination = path + "." + i;
            if (File.Exists(source)) File.Move(source, destination, overwrite: true);
        }
        if (File.Exists(path)) File.Move(path, path + ".1", overwrite: true);
        writtenBytes = 0;
        dirty = false;
    }

    void FlushWriter()
    {
        if (!dirty)
            return;
        writer!.Flush();
        dirty = false;
    }

    Exception Fail(Exception error)
    {
        failure = error;
        timer?.Dispose();
        timer = null;
        try { writer?.Dispose(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        writer = null;
        return error;
    }

    public void Dispose()
    {
        Exception? error;
        bool report = false;
        lock (gate)
        {
            if (disposed)
                return;
            disposed = true;
            timer?.Dispose();
            timer = null;
            error = failure;
            try { writer?.Dispose(); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                error ??= ex;
                report = failure is null;
            }
            writer = null;
            dirty = false;
        }
        if (error is not null)
        {
            if (report) ReportFailure(error);
            ExceptionDispatchInfo.Throw(error);
        }
    }
}
